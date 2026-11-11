# Authoritative development snapshot

`latest.sql` is captured from the designated source PC's database using `npm run snapshot:source` (first setup) or `npm run snapshot:capture` (subsequent captures).

It contains all application tables, rows, constraints, indexes, functions and sequences in PostgreSQL's `public` schema. Account password hashes and audit history are included. Uploaded receipt/proof files and PostgreSQL server roles/passwords are excluded. File references in database rows remain intact; excluded files will not display on other machines.

Only one latest SQL file belongs here. Git history retains older published versions. This directory must not be populated from fixtures or a test database. Before the first capture, replicas fail startup with instructions to obtain the authoritative snapshot.
