# Nightly backups

> **Background:** [[Deploy and CI]] · [[Row-level security]]

Every night the server copies the whole database into a file, locks it, and sends it to Cloudflare R2, a storage service somewhere else. If the server is lost, the app can come back from that file on another one.

## Predict first

1. Before every deploy the server already saves a copy of the database. Why isn't that enough?
2. The backup is encrypted. If the key is on the server too, who does that protect you from?
3. The upload command ends without an error. What could still be wrong?
4. Someone restores the file on a brand new Postgres and it fails on the first `GRANT`. What's missing?

## Files

- `deploy/backup.sh`: dump, encrypt, send, check, tidy up.
- `deploy/tasks-backup.timer`: starts it at 03:00 in India. A *timer* is systemd's alarm clock; systemd is the program that starts and watches services on Linux.
- `deploy/restore-drill.sh`: proves that a backup can be read back.

## A copy in the same house

The copy made before a deploy protects against a bad deploy. It's on the same disk as the database, so a dead disk or a closed account takes both. A backup has to be somewhere that doesn't fail together with the original.

## A lock that only closes

The file is encrypted with a *public key*. Such keys come in pairs: what the public one locks, only the private one opens. The server has the public one. It can lock a new backup every night and can't open any of them, last night's included. The private one is on the laptop and in the password manager.

So a thief who gets into R2 finds locked files. A thief on the server can read today's database, since the app has to, but no older backup. The price: lose the private key, and every backup is worthless.

## Don't trust, look

*From `deploy/backup.sh` (shortened):*
```bash
  arrived=$(rclone lsf --format s "r2:$bucket/$folder/$name") || die "couldn't check $folder/"
  [[ $arrived == "$size" ]] || die "$folder/$name has ${arrived:-no} bytes there, and $size here"
```

After sending, the script asks the storage how big the file is there. It also looks for the line `pg_dump` writes last, because a dump that was cut off is still a file.

Only then does it delete the oldest. It keeps the newest 14, *by number*. Deleting "everything older than 14 days" sounds the same, but if backups quietly stopped for a month, it could leave you with nothing.

## The drill

A backup nobody has restored is a hope. The drill restores one into an empty Postgres that's thrown away afterwards, and counts the rows. It paid off the first time.

`pg_dump` copies one *database*. Logins like `tasks_api` belong to the whole Postgres *server*, so they aren't in the file. On the old server they exist, and a restore there works. On a new one the file says "allow `tasks_app` to read this table", and there's no `tasks_app`:

*From `deploy/restore-drill.sh`:*
```sql
create role tasks_app nologin;
create role tasks_api;
grant tasks_app to tasks_api with inherit false, set true;
```

You want to learn that on a quiet evening, and not on the day the server is gone.

## Check yourself

- Which accidents does the copy before a deploy cover, and which doesn't it?
- Why may the server have the public key and not the private one?
- Why are old backups counted and not dated?
- Why did a restore need two logins created by hand?
