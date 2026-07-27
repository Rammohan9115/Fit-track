import { sqliteTable, integer, text } from 'drizzle-orm/sqlite-core';

/**
 * Phase 0 throwaway table — proves the SQLite + Drizzle migration pipeline
 * runs on app launch and that writes survive a reload. Delete this table
 * (and its migration) before Phase 1 feature work starts.
 */
export const scratchNotes = sqliteTable('scratch_notes', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  body: text('body').notNull(),
  createdAt: text('created_at').notNull(),
});
