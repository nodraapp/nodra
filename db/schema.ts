import {sqliteTable,text,integer,real,index,primaryKey,uniqueIndex} from 'drizzle-orm/sqlite-core';
export const builds=sqliteTable('ai_builds',{
  id:text('id').primaryKey(),owner:text('owner').notNull(),projectId:text('project_id').notNull(),
  status:text('status').notNull(),payload:text('payload').notNull(),providerId:text('provider_id'),
  artifact:text('artifact'),candidate:text('candidate'),requesterKey:text('requester_key'),error:text('error'),cancelRequested:integer('cancel_requested').notNull().default(0),
  inputTokens:integer('input_tokens').notNull().default(0),outputTokens:integer('output_tokens').notNull().default(0),
  costUsd:real('cost_usd').notNull().default(0),createdAt:integer('created_at').notNull(),updatedAt:integer('updated_at').notNull()
},t=>[index('ai_builds_owner_day').on(t.owner,t.createdAt)]);
export const apps=sqliteTable('app_projects',{
  owner:text('owner').notNull(),id:text('id').notNull(),name:text('name').notNull(),payload:text('payload').notNull(),revision:integer('revision').notNull().default(1),updatedAt:integer('updated_at').notNull(),archivedAt:integer('archived_at'),deletedAt:integer('deleted_at')
},t=>[primaryKey({columns:[t.owner,t.id]}),index('app_projects_owner_updated').on(t.owner,t.updatedAt)]);
export const publications=sqliteTable('public_apps',{
  id:text('id').primaryKey(),owner:text('owner').notNull(),appId:text('app_id').notNull(),
  name:text('name').notNull(),payload:text('payload').notNull(),revision:integer('revision').notNull(),
  sourceRevision:integer('source_revision').notNull(),includeStartingData:integer('include_starting_data').notNull().default(0),
  publishedAt:integer('published_at').notNull(),updatedAt:integer('updated_at').notNull(),
  galleryListedAt:integer('gallery_listed_at'),galleryDescription:text('gallery_description').notNull().default(''),galleryCategory:text('gallery_category').notNull().default('Everyday tools'),galleryScreens:integer('gallery_screens').notNull().default(0)
},t=>[uniqueIndex('public_apps_owner_app').on(t.owner,t.appId),index('public_apps_gallery_order').on(t.galleryListedAt,t.id)]);
export const versions=sqliteTable('app_versions',{owner:text('owner').notNull(),appId:text('app_id').notNull(),revision:integer('revision').notNull(),payload:text('payload').notNull(),savedAt:integer('saved_at').notNull()},t=>[primaryKey({columns:[t.owner,t.appId,t.revision]})]);
export const limits=sqliteTable('request_limits',{id:text('id').primaryKey(),count:integer('count').notNull(),resetAt:integer('reset_at').notNull()});
export const recovery=sqliteTable('account_recovery',{owner:text('owner').primaryKey(),tokenHash:text('token_hash').notNull(),createdAt:integer('created_at').notNull(),usedAt:integer('used_at')});
export const tickets=sqliteTable('support_tickets',{id:text('id').primaryKey(),owner:text('owner').notNull(),subject:text('subject').notNull(),message:text('message').notNull(),context:text('context').notNull(),status:text('status').notNull(),reply:text('reply'),createdAt:integer('created_at').notNull(),updatedAt:integer('updated_at').notNull()});
export const events=sqliteTable('ops_events',{id:text('id').primaryKey(),level:text('level').notNull(),kind:text('kind').notNull(),message:text('message').notNull(),createdAt:integer('created_at').notNull(),acknowledgedAt:integer('acknowledged_at')});
export const workspaceLinks=sqliteTable('workspace_links',{sourceOwner:text('source_owner').primaryKey(),owner:text('owner').notNull(),createdAt:integer('created_at').notNull()});
export const authorProfiles=sqliteTable('author_profiles',{owner:text('owner').primaryKey(),id:text('id').notNull(),displayName:text('display_name').notNull(),bio:text('bio').notNull().default(''),revision:integer('revision').notNull().default(1),createdAt:integer('created_at').notNull(),updatedAt:integer('updated_at').notNull()},t=>[uniqueIndex('author_profiles_public_id').on(t.id)]);
export const authorAliases=sqliteTable('author_profile_aliases',{aliasId:text('alias_id').primaryKey(),authorId:text('author_id').notNull()},t=>[index('author_aliases_target').on(t.authorId)]);
