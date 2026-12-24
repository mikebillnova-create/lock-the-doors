# Lock the doors

Two companies use the same app. Can someone at one company open the other company's rows?

This signs in to your Postgres or Supabase database as the wrong company and tries every table: read, change, delete, add, and move their own row over. Then it checks that the same person can still reach what is theirs.

**[See it run in your browser](https://mikebillnova-create.github.io/lock-the-doors/)**, on a small construction app with two made-up companies.

```
$ npm install && npm run demo

FIRST VERSION

                own rows  not signed in  read    change  delete  add     move over
budgets         ok        locked         OPEN    locked  locked  locked  locked
companies       ok        locked         locked  locked  locked  locked  -
contracts       ok        locked         locked  OPEN    locked  locked  OPEN
drawings        ok        OPEN           OPEN    OPEN    OPEN    OPEN    OPEN
members         ok        locked         locked  locked  locked  locked  OPEN
projects        ok        locked         locked  locked  locked  locked  locked
schedule        ok        locked         locked  locked  locked  OPEN    locked
project_totals  ok        OPEN           OPEN    -       -       -       -

13 open doors, 0 tables that lock out their own people, 0 not fully tested.

  drawings: past the policies, stopped by a data rule: duplicate key value violates unique constraint "drawings_project_id_sheet_version_key"
Ana moved herself into Birch and read: Land purchase, USD 4,400,000, closing 15 March
```

[`demo/before.sql`](demo/before.sql) has the mistakes, [`demo/after.sql`](demo/after.sql) the fix. After the fix the same run ends with `0 open doors, 0 tables that lock out their own people, 0 not fully tested.`

## On your own database

Use a staging copy. The run happens in one transaction that is rolled back, so nothing changes, but it holds locks on your tables while it works.

```
DATABASE_URL=postgres://... npm run check -- \
  --intruder <user id>:<company id> --owner <user id>:<company id>
```

Pick two real test users from two companies that both have some rows. It needs Node 24, and a database user that owns the tables. The company column is `company_id` unless you pass `--company-column`. Other tables are traced to it through their foreign keys. The exit code is 1 if a door is open, if someone is locked out of their own rows, or if a table could not be tried, so it can guard a pull request.

## Choices worth knowing

- **Writes are tried blind, without a `WHERE`.** Postgres also applies the read policy to an update that has a `WHERE`, and that hides tables you can overwrite but not read. `contracts` in the demo is one.
- **Foreign keys are dropped first, inside the transaction.** Otherwise a delete that your policies allow can fail on a child row and look safe.
- **A table that cannot be traced to a company is reported as not tested.** It never counts as safe.

## What it does not check

The sign-in itself, file storage, database functions you call over the API, server code, and secret keys in the browser. A clean run here says nothing about those.

## Tests

`npm test` runs against Postgres inside Node ([PGlite](https://pglite.dev)). The same attacks are also done by hand in one of the tests. On every push GitHub runs the command line version against a regular Postgres server too, once before the fix and once after.

Built with Claude Code. MIT licence.
