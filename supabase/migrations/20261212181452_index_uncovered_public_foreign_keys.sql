DO $migration$
DECLARE
  fk RECORD;
  index_name TEXT;
  column_list TEXT;
BEGIN
  FOR fk IN
    SELECT
      c.conname,
      n.nspname AS schema_name,
      t.relname AS table_name,
      c.conrelid,
      c.conkey,
      array_agg(a.attname ORDER BY k.ordinality) AS columns
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    JOIN unnest(c.conkey) WITH ORDINALITY AS k(attnum, ordinality) ON true
    JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = k.attnum
    WHERE c.contype = 'f'
      AND n.nspname = 'public'
      AND NOT EXISTS (
        SELECT 1
        FROM pg_index i
        WHERE i.indrelid = c.conrelid
          AND i.indisvalid
          AND i.indisready
          AND i.indnkeyatts >= cardinality(c.conkey)
          AND (
            SELECT array_agg(x.attnum ORDER BY x.ordinality)
            FROM unnest(i.indkey::smallint[]) WITH ORDINALITY AS x(attnum, ordinality)
            WHERE x.ordinality <= cardinality(c.conkey)
          ) = c.conkey
      )
    GROUP BY c.oid, c.conname, n.nspname, t.relname, c.conrelid, c.conkey
  LOOP
    index_name := left('idx_' || fk.table_name || '_' || substr(md5(fk.conname), 1, 8) || '_fk', 63);
    SELECT string_agg(format('%I', col), ', ') INTO column_list
    FROM unnest(fk.columns) AS col;
    EXECUTE format(
      'CREATE INDEX IF NOT EXISTS %I ON %I.%I (%s)',
      index_name, fk.schema_name, fk.table_name, column_list
    );
  END LOOP;
END
$migration$;
