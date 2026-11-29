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
