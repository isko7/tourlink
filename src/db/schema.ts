import { relations, sql } from "drizzle-orm";
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/* ------------------------------------------------------------------ */
/* Énumérations                                                        */
/* ------------------------------------------------------------------ */

export const userRole = pgEnum("user_role", ["superadmin", "admin", "user"]);
export const tripStatus = pgEnum("trip_status", ["draft", "open", "closed", "archived"]);
export const roomType = pgEnum("room_type", ["single", "double", "twin", "triple", "quad", "other"]);
export const saleStatus = pgEnum("sale_status", ["confirmed", "request", "option"]);
export const importKind = pgEnum("import_kind", ["rooming", "apis", "excursion"]);

/* ------------------------------------------------------------------ */
/* Agences et utilisateurs                                             */
/* ------------------------------------------------------------------ */

export const agencies = pgTable("agencies", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  /** Libellé court utilisé dans les légendes des exports (ex. RICHOU). */
  shortName: text("short_name").notNull(),
  /** Agence « créatrice » : crée les dossiers et voit tous les clients. */
  isMaster: boolean("is_master").notNull().default(false),
  /** Couleur de l'agence dans les exports (hex sans #). */
  color: text("color").notNull().default("A8D08D"),
  /** Ville de départ habituelle, proposée par défaut à l'import. */
  defaultDeparture: text("default_departure"),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    name: text("name").notNull(),
    passwordHash: text("password_hash").notNull(),
    role: userRole("role").notNull().default("user"),
    /** Null uniquement pour le super-administrateur. */
    agencyId: uuid("agency_id").references(() => agencies.id, { onDelete: "cascade" }),
    active: boolean("active").notNull().default(true),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("users_email_uq").on(sql`lower(${t.email})`), index("users_agency_idx").on(t.agencyId)],
);

export const sessions = pgTable(
  "sessions",
  {
    /** SHA-256 du jeton envoyé dans le cookie (le jeton brut n'est jamais stocké). */
    id: text("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

/* ------------------------------------------------------------------ */
/* Dossiers de voyage                                                   */
/* ------------------------------------------------------------------ */

export const trips = pgTable(
  "trips",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Référence interne libre (ex. 27CAPVERT). */
    reference: text("reference"),
    /** Destination / intitulé affiché dans les exports (ex. CAP VERT). */
    name: text("name").notNull(),
    startDate: date("start_date", { mode: "string" }).notNull(),
    endDate: date("end_date", { mode: "string" }).notNull(),
    maxPax: integer("max_pax"),
    status: tripStatus("status").notNull().default("open"),
    /** Afficher la colonne « Départ » dans la rooming list (auto si null). */
    showDeparture: boolean("show_departure"),
    notes: text("notes"),
    createdByAgencyId: uuid("created_by_agency_id").references(() => agencies.id, { onDelete: "set null" }),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("trips_start_idx").on(t.startDate)],
);

/** Agences participant à un dossier (les agences master voient tous les dossiers). */
export const tripAgencies = pgTable(
  "trip_agencies",
  {
    tripId: uuid("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    agencyId: uuid("agency_id")
      .notNull()
      .references(() => agencies.id, { onDelete: "cascade" }),
    /** Couleur spécifique à ce dossier (sinon couleur de l'agence). */
    colorOverride: text("color_override"),
    /** Nombre de places réservées à l'agence (indicatif). */
    quota: integer("quota"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.tripId, t.agencyId] }), index("trip_agencies_agency_idx").on(t.agencyId)],
);

export const rooms = pgTable(
  "rooms",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tripId: uuid("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    agencyId: uuid("agency_id")
      .notNull()
      .references(() => agencies.id, { onDelete: "cascade" }),
    type: roomType("type").notNull(),
    position: integer("position").notNull().default(0),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("rooms_trip_agency_idx").on(t.tripId, t.agencyId)],
);

export const travelers = pgTable(
  "travelers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tripId: uuid("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    agencyId: uuid("agency_id")
      .notNull()
      .references(() => agencies.id, { onDelete: "cascade" }),
    roomId: uuid("room_id").references(() => rooms.id, { onDelete: "set null" }),
    position: integer("position").notNull().default(0),
    civility: text("civility"), // "Mr" | "Mme" | "Mlle" | "Enf"
    lastName: text("last_name").notNull().default(""),
    firstName: text("first_name").notNull().default(""),
    maidenName: text("maiden_name"),
    gender: text("gender"), // "H" | "F"
    birthDate: date("birth_date", { mode: "string" }),
    birthPlace: text("birth_place"),
    nationality: text("nationality"), // ISO 3166 alpha-2
    docType: text("doc_type"), // "P" passeport | "I" carte d'identité
    docNumber: text("doc_number"),
    docIssueDate: date("doc_issue_date", { mode: "string" }),
    docExpiryDate: date("doc_expiry_date", { mode: "string" }),
    docIssuePlace: text("doc_issue_place"),
    departureCity: text("departure_city"),
    saleStatus: saleStatus("sale_status").notNull().default("confirmed"),
    isTourLeader: boolean("is_tour_leader").notNull().default(false),
    notes: text("notes"),
    /** Clé de rapprochement normalisée (mots du nom triés, sans accents). */
    matchKey: text("match_key").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("travelers_trip_agency_idx").on(t.tripId, t.agencyId),
    index("travelers_trip_match_idx").on(t.tripId, t.matchKey),
    index("travelers_room_idx").on(t.roomId),
  ],
);

/* ------------------------------------------------------------------ */
/* Excursions                                                           */
/* ------------------------------------------------------------------ */

export const excursions = pgTable(
  "excursions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tripId: uuid("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    date: date("date", { mode: "string" }),
    description: text("description"),
    price: text("price"),
    capacity: integer("capacity"),
    /** Le tour leader participe-t-il (ligne dédiée dans l'export) ? */
    includeTourLeader: boolean("include_tour_leader").notNull().default(true),
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("excursions_trip_idx").on(t.tripId)],
);

export const excursionRegistrations = pgTable(
  "excursion_registrations",
  {
    excursionId: uuid("excursion_id")
      .notNull()
      .references(() => excursions.id, { onDelete: "cascade" }),
    travelerId: uuid("traveler_id")
      .notNull()
      .references(() => travelers.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.excursionId, t.travelerId] }), index("exc_reg_traveler_idx").on(t.travelerId)],
);

/* ------------------------------------------------------------------ */
/* Historique des imports                                               */
/* ------------------------------------------------------------------ */

export const imports = pgTable(
  "imports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tripId: uuid("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    agencyId: uuid("agency_id")
      .notNull()
      .references(() => agencies.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    kind: importKind("kind").notNull(),
    excursionId: uuid("excursion_id").references(() => excursions.id, { onDelete: "set null" }),
    fileName: text("file_name").notNull(),
    fileSize: integer("file_size").notNull(),
    method: text("method").notNull(), // "parser" | "ai" | "manual"
    stats: jsonb("stats").$type<Record<string, number>>().notNull().default({}),
    warnings: jsonb("warnings").$type<string[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("imports_trip_idx").on(t.tripId, t.createdAt)],
);

/* ------------------------------------------------------------------ */
/* Relations                                                            */
/* ------------------------------------------------------------------ */

export const agenciesRelations = relations(agencies, ({ many }) => ({
  users: many(users),
  tripLinks: many(tripAgencies),
}));

export const usersRelations = relations(users, ({ one }) => ({
  agency: one(agencies, { fields: [users.agencyId], references: [agencies.id] }),
}));

export const tripsRelations = relations(trips, ({ many, one }) => ({
  agencies: many(tripAgencies),
  rooms: many(rooms),
  travelers: many(travelers),
  excursions: many(excursions),
  createdByAgency: one(agencies, { fields: [trips.createdByAgencyId], references: [agencies.id] }),
}));

export const tripAgenciesRelations = relations(tripAgencies, ({ one }) => ({
  trip: one(trips, { fields: [tripAgencies.tripId], references: [trips.id] }),
  agency: one(agencies, { fields: [tripAgencies.agencyId], references: [agencies.id] }),
}));

export const roomsRelations = relations(rooms, ({ one, many }) => ({
  trip: one(trips, { fields: [rooms.tripId], references: [trips.id] }),
  agency: one(agencies, { fields: [rooms.agencyId], references: [agencies.id] }),
  travelers: many(travelers),
}));

export const travelersRelations = relations(travelers, ({ one, many }) => ({
  trip: one(trips, { fields: [travelers.tripId], references: [trips.id] }),
  agency: one(agencies, { fields: [travelers.agencyId], references: [agencies.id] }),
  room: one(rooms, { fields: [travelers.roomId], references: [rooms.id] }),
  registrations: many(excursionRegistrations),
}));

export const excursionsRelations = relations(excursions, ({ one, many }) => ({
  trip: one(trips, { fields: [excursions.tripId], references: [trips.id] }),
  registrations: many(excursionRegistrations),
}));

export const excursionRegistrationsRelations = relations(excursionRegistrations, ({ one }) => ({
  excursion: one(excursions, { fields: [excursionRegistrations.excursionId], references: [excursions.id] }),
  traveler: one(travelers, { fields: [excursionRegistrations.travelerId], references: [travelers.id] }),
}));

export type Agency = typeof agencies.$inferSelect;
export type User = typeof users.$inferSelect;
export type Trip = typeof trips.$inferSelect;
export type Room = typeof rooms.$inferSelect;
export type Traveler = typeof travelers.$inferSelect;
export type Excursion = typeof excursions.$inferSelect;
export type RoomType = (typeof roomType.enumValues)[number];
export type SaleStatus = (typeof saleStatus.enumValues)[number];
export type ImportKind = (typeof importKind.enumValues)[number];
