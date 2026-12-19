ALTER TABLE users
  ALTER COLUMN name TYPE varchar(120),
  ALTER COLUMN department TYPE varchar(150),
  ADD COLUMN company varchar(150),
  ADD COLUMN job_title varchar(150),
  ADD COLUMN bio text CHECK (char_length(bio) <= 2000),
  ADD COLUMN avatar_url varchar(500),
  ADD COLUMN is_alumni boolean,
  ADD COLUMN password_hash text,
  ADD COLUMN email_verified boolean NOT NULL DEFAULT false,
  ADD COLUMN session_version integer NOT NULL DEFAULT 0;

CREATE TABLE account_links (
  digest text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('activate', 'verify', 'reset')),
  email varchar(255) NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz
);

CREATE UNIQUE INDEX one_pending_link ON account_links (user_id, purpose) WHERE consumed_at IS NULL;

CREATE FUNCTION account_changes() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.is_alumni := COALESCE(NEW.is_alumni, OLD.role = 'alumni');
  IF NEW.email IS DISTINCT FROM OLD.email THEN
    NEW.email_verified := false;
  END IF;
  IF NEW.password_hash IS DISTINCT FROM OLD.password_hash OR NEW.email IS DISTINCT FROM OLD.email THEN
    UPDATE account_links SET consumed_at = now() WHERE user_id = OLD.id AND consumed_at IS NULL;
  END IF;
  IF NEW.password_hash IS DISTINCT FROM OLD.password_hash OR NEW.email IS DISTINCT FROM OLD.email OR NEW.role <> OLD.role THEN
    NEW.session_version := OLD.session_version + 1;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER users_account_changes BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION account_changes();
