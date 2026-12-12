-- Remove non-application table privileges from browser-facing roles.
-- RLS does not protect TRUNCATE; browser roles must never receive it.
REVOKE TRUNCATE, REFERENCES, TRIGGER ON ALL TABLES IN SCHEMA public
  FROM PUBLIC, anon, authenticated;

-- Prevent future tables created by the normal migration role from inheriting
-- these unsafe privileges.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLES
  FROM PUBLIC, anon, authenticated;
