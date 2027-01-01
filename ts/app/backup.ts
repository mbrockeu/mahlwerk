// The iCloud file backup of the app (the native side keeps the files in the app's iCloud folder; see ts/PORTING.md "App-Host"):
// three routes that exist only in the app host, never in the server, reached through window.mahlwerkHost.request.
// - GET  /api/v1/me/backup          -> {filename, zip_base64, counts, empty}: the ZIP of GET /me/export (format 2, everything) without
//   the values from Apple Health (App Review 5.1.3); `counts` of the day-based kinds is what the file holds
// - GET  /api/v1/me/backup/state    -> {empty, counts}: empty = nothing of the person's own yet (Health values do not count)
// - POST /api/v1/me/backup/restore  {zip_base64} -> like "replace" of the import, as one transaction; 422 for a broken file;
//   the answer names `exported_at`, the moment the file was made (the viewer on the iPad shows it)
// The body is text on the native side, hence base64. Stored secrets (the Cookidoo account) are never part of an export.
import { z } from 'zod';
import { sessionUser } from '../core/auth.ts';
import { decodeImport, modesAllowed, ownCounts, parseExport, runImport } from '../core/dataImport.ts';
import { today } from '../core/dates.ts';
import { exportCounts, exportData, fileName, withoutHealth, zipExport } from '../core/export.ts';
import type { Db } from '../core/db.ts';
import { HttpError, parse, route, type Route } from '../core/http.ts';
import { heavy, REASONS } from '../core/routes/dataImport.ts';
import { setSetting } from '../core/store/settings.ts';
import { fromB64, toB64 } from './bridge.ts';

const restoreIn = z.object({ zip_base64: z.string().min(1) });

/** A fresh database as far as the person's own entries go: no diary entry, own recipe, template, own product or goal. Weight,
 * activity, sleep, workouts and water do not count: the Health sync fills them right after a new install, before the app asks
 * whether to restore a backup. */
async function isEmpty(db: Db, userId: number): Promise<boolean> {
  const row = await db.get(`SELECT
      EXISTS (SELECT 1 FROM diary_entry WHERE user_id = ?) OR EXISTS (SELECT 1 FROM template WHERE user_id = ?)
      OR EXISTS (SELECT 1 FROM recipe WHERE created_by = ?) OR EXISTS (SELECT 1 FROM food WHERE created_by = ? AND source = 'own' AND found = 1)
      OR EXISTS (SELECT 1 FROM goal WHERE user_id = ?) AS has`, [userId, userId, userId, userId, userId]);
  return !row?.has;
}

export const BACKUP_ROUTES: Route[] = [
  route('GET', '/api/v1/me/backup', async (req) => {
    const user = await sessionUser(req);
    // without the values from Apple Health (App Review 5.1.3); after a restore the app reads them from Health again
    const data = withoutHealth(await exportData(req.ctx.db, user, null, null, req.ctx.now()));
    const zip = await zipExport(data, 'de', req.ctx.now());
    return { filename: fileName(user.username, today()), zip_base64: toB64(zip), counts: { ...(await ownCounts(req.ctx.db, user.id)), ...exportCounts(data) },
      empty: await isEmpty(req.ctx.db, user.id) };
  }),

  route('GET', '/api/v1/me/backup/state', async (req) => {
    const user = await sessionUser(req);
    return { empty: await isEmpty(req.ctx.db, user.id), counts: await ownCounts(req.ctx.db, user.id) };
  }),

  route('POST', '/api/v1/me/backup/restore', async (req) => {
    const user = await sessionUser(req);
    const body = parse(restoreIn, req.body);
    let bytes: Uint8Array;
    try { bytes = fromB64(body.zip_base64); } catch { throw new HttpError(422, 'the backup is not valid base64'); }
    return heavy(req, user.id, async () => {
      const file = parseExport(await decodeImport(bytes));
      const result = await req.ctx.db.tx(async (tx) => {
        const reason = modesAllowed(file, await ownCounts(tx, user.id)).replace;
        if (reason) throw new HttpError(422, REASONS.replace[reason]!);
        const done = await runImport(tx, user, file, 'replace', true, req.ctx.now());
        // whoever restores a backup is no new user: the introduction tour does not start again (a backup made before the tour
        // was seen, or the demo file, carries no tour_seen)
        await setSetting(tx, user.id, 'tour_seen', true);
        return done;
      });
      return { replaced: true, imported: result.counts, deleted: result.deleted, exported_at: file.exported_at ?? null };
    });
  }),
];
