import { sql, type SQL } from 'drizzle-orm';
import {
  pgEnum,
  pgTable,
  pgView,
  uuid,
  varchar,
  text,
  timestamp,boolean,
  smallint,
  numeric,date,
  jsonb,
  integer,index,
  uniqueIndex,
  unique,
  check,
  primaryKey,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

export const facilities = pgTable('facilities', {
  id: uuid('id').defaultRandom().primaryKey(),

  name: varchar('name', { length: 150 }).notNull(),
  type: pgEnum('facility_type', ['AAM','SUB_CENTRE','PHC', 'CHC',])('type').notNull(),
  parentPhcId: uuid('parent_phc_id').references(
    (): AnyPgColumn => facilities.id,

    { onDelete: 'set null' },

  ),
  address: text('address'),

  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});


export const villages = pgTable(
  'villages',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: varchar('name', { length: 150 }).notNull(),
    taluka: varchar('taluka', { length: 100 }),
    district: varchar('district', { length: 100 }).default('Belagavi'),
    aamFacilityId: uuid('aam_facility_id')
      .notNull()
      .references(() => facilities.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [unique('villages_name_taluka_district_unique').on(t.name, t.taluka, t.district)],
);


