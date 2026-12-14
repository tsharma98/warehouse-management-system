-- Read-only check of the WMS roles and privileges in the CURRENT database (FIX-001 F-04).
--
-- Fails (psql exits non-zero) when a least-privilege or append-only rule is broken; each broken
-- rule is printed as a "problem:" WARNING. Provider-level settings this project does not own
-- (PUBLIC database privileges, tables outside schema `wms` that wms_runtime can reach) are only
-- printed as "advisory:" NOTICEs. Works before `pnpm db:migrate` (role and database checks) and
-- after it (schema `wms` checks too). Any role can run it: it reads catalogs only.
--
--   psql "$ADMIN_URL" -X -f infra/db/verify-provisioning.sql
--
-- Run automatically at the end of provision-managed.sql and by infra/db/managed-sim.sh.

\set ON_ERROR_STOP on
BEGIN READ ONLY;

SELECT r.rolname AS role, r.rolcanlogin AS login, r.rolsuper AS superuser, r.rolcreatedb AS createdb,
       r.rolcreaterole AS createrole, r.rolreplication AS replication, r.rolbypassrls AS bypassrls,
       (SELECT string_agg(g.rolname, ', ' ORDER BY g.rolname)
          FROM pg_auth_members am JOIN pg_roles g ON g.oid = am.roleid WHERE am.member = r.oid) AS member_of,
       (SELECT string_agg(m.rolname || CASE WHEN am.admin_option THEN ' (admin option)' ELSE '' END, ', ' ORDER BY m.rolname)
          FROM pg_auth_members am JOIN pg_roles m ON m.oid = am.member WHERE am.roleid = r.oid) AS members
FROM pg_roles r
WHERE r.rolname IN ('wms_migrator', 'wms_runtime')
ORDER BY r.rolname;

DO $verify$
DECLARE
  wms_oid oid := (SELECT oid FROM pg_namespace WHERE nspname = 'wms');
  missing text := (SELECT string_agg(r, ', ') FROM unnest(ARRAY['wms_migrator', 'wms_runtime']) AS r
                   WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = r));
  item record;
  problems integer := 0;
BEGIN
  IF missing IS NOT NULL THEN
    RAISE EXCEPTION 'WMS provisioning verification failed: role(s) % missing', missing;
  END IF;

  FOR item IN
    -- Roles: can log in, and hold no elevated attribute.
    SELECT format('role %s: %s', r.rolname, a.attr) AS problem
    FROM pg_roles r,
      LATERAL (VALUES (NOT r.rolcanlogin, 'cannot log in (LOGIN missing)'),
                      (r.rolsuper, 'has SUPERUSER'),
                      (r.rolcreatedb, 'has CREATEDB'),
                      (r.rolcreaterole, 'has CREATEROLE'),
                      (r.rolreplication, 'has REPLICATION'),
                      (r.rolbypassrls, 'has BYPASSRLS')) AS a(bad, attr)
    WHERE r.rolname IN ('wms_migrator', 'wms_runtime') AND a.bad

    -- Memberships: a WMS role inherits nothing, and only administrators can act as one.
    UNION ALL
    SELECT format('role %s is a member of %s (inherits or can SET ROLE to its privileges)', m.rolname, g.rolname)
    FROM pg_auth_members am JOIN pg_roles m ON m.oid = am.member JOIN pg_roles g ON g.oid = am.roleid
    WHERE m.rolname IN ('wms_migrator', 'wms_runtime')
    UNION ALL
    SELECT format('role %s is granted to %s, which is neither SUPERUSER nor CREATEROLE', g.rolname, m.rolname)
    FROM pg_auth_members am JOIN pg_roles m ON m.oid = am.member JOIN pg_roles g ON g.oid = am.roleid
    WHERE g.rolname IN ('wms_migrator', 'wms_runtime') AND NOT (m.rolsuper OR m.rolcreaterole)

    -- Database: both roles connect; only the migration owner may create schemas.
    UNION ALL
    SELECT format('%s lacks %s on database %s', v.role, v.privilege, current_database())
    FROM (VALUES ('wms_migrator', 'CONNECT'), ('wms_migrator', 'CREATE'), ('wms_runtime', 'CONNECT')) AS v(role, privilege)
    WHERE NOT has_database_privilege(v.role, current_database(), v.privilege)
    UNION ALL
    SELECT format('wms_runtime has CREATE on database %s', current_database())
    WHERE has_database_privilege('wms_runtime', current_database(), 'CREATE')
    UNION ALL
    SELECT format('wms_runtime can create objects in schema %s', n.nspname)
    FROM pg_namespace n
    WHERE has_schema_privilege('wms_runtime', n.oid, 'CREATE')

    -- Default privileges must not pre-grant anything on objects the migration owner creates.
    UNION ALL
    SELECT format('default privileges of %s%s grant %s to %s', pg_get_userbyid(d.defaclrole),
                  coalesce(' in schema ' || n.nspname, ''), a.privilege_type,
                  CASE a.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END)
    FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid = d.defaclnamespace,
      LATERAL aclexplode(d.defaclacl) a
    WHERE (d.defaclrole = 'wms_migrator'::regrole OR d.defaclnamespace = wms_oid) AND a.grantee <> d.defaclrole

    -- Schema wms (once migrated): owned by wms_migrator; wms_runtime only uses it.
    UNION ALL
    SELECT format('schema wms is owned by %s, not wms_migrator', pg_get_userbyid(n.nspowner))
    FROM pg_namespace n WHERE n.oid = wms_oid AND n.nspowner <> 'wms_migrator'::regrole
    UNION ALL
    SELECT format('schema wms grants %s to %s', a.privilege_type,
                  CASE a.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END)
    FROM pg_namespace n, LATERAL aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner))) a
    WHERE n.oid = wms_oid AND a.grantee <> n.nspowner
      AND NOT (a.grantee = 'wms_runtime'::regrole AND a.privilege_type = 'USAGE')
    UNION ALL
    SELECT format('relation %s is owned by %s, not wms_migrator', c.oid::regclass, pg_get_userbyid(c.relowner))
    FROM pg_class c WHERE c.relnamespace = wms_oid AND c.relowner <> 'wms_migrator'::regrole
    UNION ALL
    SELECT format('function %s is owned by %s, not wms_migrator', p.oid::regprocedure, pg_get_userbyid(p.proowner))
    FROM pg_proc p WHERE p.pronamespace = wms_oid AND p.proowner <> 'wms_migrator'::regrole

    -- wms_runtime: DML without DELETE/TRUNCATE; history tables and inventory balances (changed only
    -- by the ledger trigger) are SELECT/INSERT only. No one else.
    UNION ALL
    SELECT format('%s grants %s to %s', c.oid::regclass, a.privilege_type,
                  CASE a.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END)
    FROM pg_class c, LATERAL aclexplode(c.relacl) a
    WHERE c.relnamespace = wms_oid AND a.grantee <> c.relowner
      AND NOT (a.grantee = 'wms_runtime'::regrole
               AND a.privilege_type = ANY (CASE WHEN c.relname IN ('operations', 'audit_events', 'lots',
                                                                     'inventory_movements', 'inventory_balances', 'package_contents', 'synthetic_demand')
                                                THEN ARRAY['SELECT', 'INSERT']
                                                ELSE ARRAY['SELECT', 'INSERT', 'UPDATE'] END))
    UNION ALL
    SELECT format('column %s.%s grants %s to %s', c.oid::regclass, att.attname, a.privilege_type,
                  CASE a.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END)
    FROM pg_attribute att JOIN pg_class c ON c.oid = att.attrelid, LATERAL aclexplode(att.attacl) a
    WHERE c.relnamespace = wms_oid AND a.grantee <> c.relowner
    UNION ALL
    SELECT format('function %s grants %s to %s', p.oid::regprocedure, a.privilege_type,
                  CASE a.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END)
    FROM pg_proc p, LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    WHERE p.pronamespace = wms_oid AND a.grantee <> p.proowner

    -- Append-only history: an enabled BEFORE UPDATE OR DELETE row trigger on each history table.
    UNION ALL
    SELECT format('append-only trigger on %s is missing, disabled or incomplete', c.oid::regclass)
    FROM pg_class c
    WHERE c.relnamespace = wms_oid AND c.relkind = 'r'
      AND c.relname IN ('operations', 'audit_events', 'lots', 'inventory_movements', 'package_contents', 'synthetic_demand')
      AND NOT EXISTS (
        SELECT FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
        WHERE t.tgrelid = c.oid AND NOT t.tgisinternal AND t.tgenabled IN ('O', 'A')
          AND p.pronamespace = wms_oid AND p.proname = 'reject_history_mutation'
          AND t.tgtype & 1 = 1    -- FOR EACH ROW
          AND t.tgtype & 2 = 2    -- BEFORE
          AND t.tgtype & 8 = 8    -- DELETE
          AND t.tgtype & 16 = 16) -- UPDATE
  LOOP
    RAISE WARNING 'problem: %', item.problem;
    problems := problems + 1;
  END LOOP;

  FOR item IN
    SELECT format('PUBLIC holds %s on database %s, so wms_runtime does too (provider-managed)',
                  a.privilege_type, d.datname) AS note
    FROM pg_database d, LATERAL aclexplode(coalesce(d.datacl, acldefault('d', d.datdba))) a
    WHERE d.datname = current_database() AND a.grantee = 0
    UNION ALL
    SELECT format('wms_runtime can read or write %s table(s) in schema %s through grants outside this project',
                  count(*), n.nspname)
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f')
      AND n.nspname NOT IN ('wms', 'pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg\_%'
      AND has_schema_privilege('wms_runtime', n.oid, 'USAGE')
      AND has_table_privilege('wms_runtime', c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE')
    GROUP BY n.nspname
  LOOP
    RAISE NOTICE 'advisory: %', item.note;
  END LOOP;

  IF problems > 0 THEN
    RAISE EXCEPTION 'WMS provisioning verification failed: % problem(s), listed above', problems;
  END IF;
  RAISE NOTICE 'WMS provisioning verification passed for database % (%)', current_database(),
    CASE WHEN wms_oid IS NULL THEN 'roles and database grants; schema wms not migrated yet'
         ELSE 'roles, database grants and schema wms' END;
END
$verify$;

COMMIT;
