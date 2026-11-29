CREATE TABLE IF NOT EXISTS ai_builds (
 id TEXT PRIMARY KEY,owner TEXT NOT NULL,project_id TEXT NOT NULL,
 status TEXT NOT NULL,payload TEXT NOT NULL,provider_id TEXT,artifact TEXT,error TEXT,
 cancel_requested INTEGER NOT NULL DEFAULT 0,input_tokens INTEGER NOT NULL DEFAULT 0,
 output_tokens INTEGER NOT NULL DEFAULT 0,cost_usd DOUBLE PRECISION NOT NULL DEFAULT 0,
 created_at DOUBLE PRECISION NOT NULL,updated_at DOUBLE PRECISION NOT NULL
);
CREATE INDEX IF NOT EXISTS ai_builds_owner_day ON ai_builds(owner,created_at);
CREATE TABLE IF NOT EXISTS app_projects (
 owner TEXT NOT NULL,id TEXT NOT NULL,name TEXT NOT NULL,payload TEXT NOT NULL,
 revision INTEGER NOT NULL DEFAULT 1,updated_at DOUBLE PRECISION NOT NULL,
 PRIMARY KEY(owner,id)
);
CREATE INDEX IF NOT EXISTS app_projects_owner_updated ON app_projects(owner,updated_at);
CREATE TABLE IF NOT EXISTS public_apps (
 id TEXT PRIMARY KEY,owner TEXT NOT NULL,app_id TEXT NOT NULL,name TEXT NOT NULL,payload TEXT NOT NULL,
 revision INTEGER NOT NULL,source_revision INTEGER NOT NULL,include_starting_data INTEGER NOT NULL DEFAULT 0,
 published_at DOUBLE PRECISION NOT NULL,updated_at DOUBLE PRECISION NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS public_apps_owner_app ON public_apps(owner,app_id);
ALTER TABLE public_apps ADD COLUMN IF NOT EXISTS gallery_listed_at DOUBLE PRECISION;
ALTER TABLE public_apps ADD COLUMN IF NOT EXISTS gallery_description TEXT NOT NULL DEFAULT '';
ALTER TABLE public_apps ADD COLUMN IF NOT EXISTS gallery_category TEXT NOT NULL DEFAULT 'Everyday tools';
ALTER TABLE public_apps ADD COLUMN IF NOT EXISTS gallery_screens INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS public_apps_gallery_order ON public_apps(gallery_listed_at,id);

ALTER TABLE ai_builds ADD COLUMN IF NOT EXISTS candidate TEXT;
ALTER TABLE ai_builds ADD COLUMN IF NOT EXISTS requester_key TEXT;
ALTER TABLE app_projects ADD COLUMN IF NOT EXISTS archived_at DOUBLE PRECISION;
ALTER TABLE app_projects ADD COLUMN IF NOT EXISTS deleted_at DOUBLE PRECISION;
CREATE TABLE IF NOT EXISTS app_versions (owner TEXT NOT NULL,app_id TEXT NOT NULL,revision INTEGER NOT NULL,payload TEXT NOT NULL,saved_at DOUBLE PRECISION NOT NULL,PRIMARY KEY(owner,app_id,revision));
CREATE TABLE IF NOT EXISTS request_limits (id TEXT PRIMARY KEY,count INTEGER NOT NULL,reset_at DOUBLE PRECISION NOT NULL);
CREATE TABLE IF NOT EXISTS account_recovery (owner TEXT PRIMARY KEY,token_hash TEXT NOT NULL,created_at DOUBLE PRECISION NOT NULL,used_at DOUBLE PRECISION);
CREATE TABLE IF NOT EXISTS support_tickets (id TEXT PRIMARY KEY,owner TEXT NOT NULL,subject TEXT NOT NULL,message TEXT NOT NULL,context TEXT NOT NULL,status TEXT NOT NULL,reply TEXT,created_at DOUBLE PRECISION NOT NULL,updated_at DOUBLE PRECISION NOT NULL);
CREATE TABLE IF NOT EXISTS ops_events (id TEXT PRIMARY KEY,level TEXT NOT NULL,kind TEXT NOT NULL,message TEXT NOT NULL,created_at DOUBLE PRECISION NOT NULL,acknowledged_at DOUBLE PRECISION);

CREATE TABLE IF NOT EXISTS workspace_links (source_owner TEXT PRIMARY KEY,owner TEXT NOT NULL,created_at DOUBLE PRECISION NOT NULL);
CREATE TABLE IF NOT EXISTS author_profiles (owner TEXT PRIMARY KEY,id TEXT NOT NULL,display_name TEXT NOT NULL,bio TEXT NOT NULL DEFAULT '',revision INTEGER NOT NULL DEFAULT 1,created_at DOUBLE PRECISION NOT NULL,updated_at DOUBLE PRECISION NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS author_profiles_public_id ON author_profiles(id);
CREATE TABLE IF NOT EXISTS author_profile_aliases (alias_id TEXT PRIMARY KEY,author_id TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS author_aliases_target ON author_profile_aliases(author_id);

CREATE TABLE IF NOT EXISTS market_orders (
	id text PRIMARY KEY NOT NULL,
	owner text NOT NULL,
	kind text NOT NULL,
	subject_id text NOT NULL,
	seller_owner text,
	name text NOT NULL,
	payload text,
	revision integer,
	payer text NOT NULL,
	recipient text NOT NULL,
	amount_units text NOT NULL,
	quote_payload text,
	min_block text NOT NULL,
	status text NOT NULL,
	submitted_hash text,
	tx_hash text,
	created_at DOUBLE PRECISION NOT NULL,
	expires_at DOUBLE PRECISION NOT NULL,
	paid_at DOUBLE PRECISION
);

CREATE UNIQUE INDEX IF NOT EXISTS market_orders_transaction ON market_orders (tx_hash);
CREATE INDEX IF NOT EXISTS market_orders_owner ON market_orders (owner,created_at);
CREATE INDEX IF NOT EXISTS market_orders_seller ON market_orders (seller_owner,paid_at);
CREATE TABLE IF NOT EXISTS market_publications (
	owner text NOT NULL,
	app_id text NOT NULL,
	order_id text,
	paid_at DOUBLE PRECISION NOT NULL,
	PRIMARY KEY(owner, app_id)
);

CREATE TABLE IF NOT EXISTS market_purchases (
	owner text NOT NULL,
	public_id text NOT NULL,
	seller_owner text NOT NULL,
	order_id text NOT NULL,
	name text NOT NULL,
	payload text NOT NULL,
	revision integer NOT NULL,
	paid_at DOUBLE PRECISION NOT NULL,
	PRIMARY KEY(owner, public_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS market_purchase_order ON market_purchases (order_id);
CREATE TABLE IF NOT EXISTS market_wallets (
	owner text PRIMARY KEY NOT NULL,
	address text NOT NULL,
	verified_at DOUBLE PRECISION NOT NULL
);

CREATE TABLE IF NOT EXISTS wallet_challenges (
	id text PRIMARY KEY NOT NULL,
	owner text NOT NULL,
	address text NOT NULL,
	message text NOT NULL,
	expires_at DOUBLE PRECISION NOT NULL,
	used_at DOUBLE PRECISION
);

CREATE INDEX IF NOT EXISTS wallet_challenges_owner ON wallet_challenges (owner);
ALTER TABLE public_apps ADD COLUMN IF NOT EXISTS access_mode text DEFAULT 'free' NOT NULL;
ALTER TABLE public_apps ADD COLUMN IF NOT EXISTS price_units text DEFAULT '0' NOT NULL;
ALTER TABLE public_apps ADD COLUMN IF NOT EXISTS payout_address text;

ALTER TABLE market_orders ADD COLUMN IF NOT EXISTS send_lease TEXT;
