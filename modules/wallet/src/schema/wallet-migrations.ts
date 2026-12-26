import type { Migration } from '@heynixie/kernel';
import { sql } from 'kysely';

// Rebuilt from the wallet's events. No row holds what you bought or a part of a card.
const PURCHASES_MIGRATION: Migration = {
  name: 'create-purchases-and-rates',
  up: async (db) => {
    await sql`CREATE TABLE wallet_purchases (
      purchase_id TEXT PRIMARY KEY,
      short_id TEXT,
      action_id TEXT NOT NULL,
      thread_id TEXT,
      item_id TEXT NOT NULL,
      purchased_at_ms INTEGER NOT NULL,
      amount_micros INTEGER NOT NULL,
      currency TEXT NOT NULL,
      page_total_micros INTEGER,
      charged_micros INTEGER,
      rate_dollars TEXT,
      rate_date TEXT,
      shop TEXT NOT NULL,
      card_id TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('paid', 'unconfirmed', 'not-charged')),
      allowed_by TEXT NOT NULL CHECK (allowed_by IN ('approval', 'rule')),
      repeats TEXT CHECK (repeats IN ('monthly', 'yearly')),
      cancelled_at_ms INTEGER,
      seq INTEGER NOT NULL) STRICT`.execute(db);

    await sql`CREATE INDEX wallet_purchases_time ON wallet_purchases (purchased_at_ms, seq)`.execute(
      db,
    );

    await sql`CREATE TABLE wallet_items (
      item_id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL) STRICT`.execute(db);

    await sql`CREATE TABLE wallet_started (
      purchase_id TEXT PRIMARY KEY,
      allowed_by TEXT NOT NULL CHECK (allowed_by IN ('approval', 'rule')),
      started_at_ms INTEGER NOT NULL) STRICT`.execute(db);

    await sql`CREATE TABLE wallet_rates (
      currency TEXT PRIMARY KEY,
      dollars TEXT NOT NULL,
      date TEXT NOT NULL,
      subject_id TEXT NOT NULL,
      read_at_ms INTEGER NOT NULL) STRICT`.execute(db);
  },
};

export const WALLET_MIGRATIONS: readonly Migration[] = [PURCHASES_MIGRATION];
