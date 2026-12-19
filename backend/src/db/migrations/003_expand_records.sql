-- Leave existing timestamps intact. Legacy notices derive a date on read.
ALTER TABLE announcements
  ALTER COLUMN title TYPE varchar(200),
  ALTER COLUMN content SET DEFAULT '',
  ALTER COLUMN category SET DEFAULT 'general',
  ALTER COLUMN author SET DEFAULT 'Alumni Office',
  DROP CONSTRAINT announcements_title_length_chk,
  DROP CONSTRAINT announcements_content_length_chk,
  ADD CHECK (char_length(btrim(title)) >= 2),
  ADD CHECK (char_length(content) <= 5000),
  ADD COLUMN publication_date date,
  ADD COLUMN publisher_id uuid REFERENCES users (id) ON DELETE SET NULL;

CREATE INDEX announcements_publisher_idx ON announcements (publisher_id);

ALTER TABLE job_postings
  ALTER COLUMN location TYPE varchar(150),
  DROP CONSTRAINT job_postings_title_length_chk,
  DROP CONSTRAINT job_postings_company_length_chk,
  ADD CHECK (char_length(btrim(title)) > 0),
  ADD CHECK (char_length(btrim(company)) > 0),
  ADD COLUMN city varchar(100),
  ADD COLUMN requirements text CHECK (char_length(requirements) <= 5000),
  ADD COLUMN salary varchar(100),
  ADD COLUMN contact_email varchar(255),
  ADD COLUMN application_deadline date,
  ADD COLUMN status varchar(10) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'draft', 'closed'));

-- A table-wide check would prevent unrelated edits to longer historical titles.
CREATE FUNCTION check_job_title() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF char_length(btrim(NEW.title)) > 120 AND
     (TG_OP = 'INSERT' OR NEW.title IS DISTINCT FROM OLD.title) THEN
    RAISE EXCEPTION 'Job title exceeds 120 characters' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER job_title_limit BEFORE INSERT OR UPDATE OF title ON job_postings
  FOR EACH ROW EXECUTE FUNCTION check_job_title();

ALTER TABLE applications
  DROP CONSTRAINT applications_status_chk,
  ADD CONSTRAINT applications_status_chk CHECK (
    status IN ('applied', 'reviewing', 'interview', 'accepted', 'rejected', 'withdrawn')
  ),
  ADD COLUMN resume_url varchar(500);
