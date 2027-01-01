# Running EduManage for a school

One computer or small server runs two containers: the system (web app and API together) and its
MySQL database. You need Docker with the compose plugin, about 2 GB of memory, and a copy of this
repository.

## First start

```bash
cp .env.production.example .env.production
nano .env.production          # DB_PASSWORD, JWT_SECRET, the principal's email and password, school name
npm run prod:up               # or: docker compose --env-file .env.production -f docker-compose.prod.yml up -d --build
```

Open http://localhost:4000, sign in as the principal and change the password under **My account**.
Then, in this order:

1. **Settings**: address, phone, bank account for challans, late fine.
2. **Calendar**: school days and holidays. Reminders to parents follow it.
3. **Classes**, **Teachers**, then **Students** (an Excel sheet saved as CSV can be imported).
4. **Timetable → School day** for the periods, then each class's lessons.
5. **Users & access**: accounts for the office, accountant and teachers.

Nothing is sent to parents until email, SMS or WhatsApp is set up; until then messages are only
recorded in the Outbox.

## Who can reach it

**Over the internet, with https (recommended).** Keep `HTTP_BIND=127.0.0.1`, point the school's domain
at the server, and put a web server in front. With [Caddy](https://caddyserver.com), which gets the
certificate itself, this is the whole configuration:

```
school.example.pk {
    reverse_proxy 127.0.0.1:4000
}
```

Set `PUBLIC_BASE_URL=https://school.example.pk` and `TRUST_PROXY=1`, and run `npm run prod:up` again.
`TRUST_PROXY` matters: without it every visitor seems to come from the same address, so a few wrong
passwords by one person would lock everyone out for 15 minutes. With nginx, also turn off buffering
(`proxy_buffering off;`), or the assistant's answers arrive in one piece instead of as they are written.

WhatsApp, SMS receipts, 1Bill and Raast notices need this public address.

**Only inside the school.** Set `HTTP_BIND=0.0.0.0` and leave `PUBLIC_BASE_URL` and `TRUST_PROXY` empty.
Others on the same network open `http://<the computer's address>:4000`. Passwords then travel
unencrypted over the school's own network.

## Backups

```bash
./scripts/backup.sh                                          # saves backups/edumanage-<date>.sql.gz
./scripts/restore.sh backups/edumanage-2027-01-01-020000.sql.gz
```

The system keeps running during a backup. Restoring first backs up the current data, then replaces
everything with the chosen file. To back up every night at 2:00, run `crontab -e` and add:

```
0 2 * * * /path/to/school-management-system/scripts/backup.sh >> /var/log/edumanage-backup.log 2>&1
```

Files older than 30 days are deleted (`KEEP_DAYS`). **Copy them to another place** (a USB disk or cloud
storage): a backup on the same computer is lost with it. They hold every family's details, so keep
them private. Keep a copy of `.env.production` as well. Try a restore once before you depend on it.

## Updating

```bash
./scripts/backup.sh
git pull
npm run prod:up
```

New database migrations are applied before the new version starts.

## When something is wrong

| Problem                                  | What to do                                                                                                              |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Is it running?                           | `docker ps` shows both containers as _healthy_; `curl http://localhost:4000/ready` answers `{"status":"ready"}`         |
| What happened?                           | `docker logs --tail 100 edumanage-app`                                                                                  |
| The principal forgot the password        | `docker exec edumanage-app node src/cli/reset-password.js principal@school.pk` prints a new temporary one               |
| Someone else forgot theirs               | The principal or admin sets a new one under **Users & access**                                                          |
| "DB_PASSWORD" changed and it won't start | Put the old password back: the database keeps the one from its first start                                              |
| Stop everything (data is kept)           | `docker compose --env-file .env.production -f docker-compose.prod.yml down` (never add `-v`: that deletes the database) |

## Without Docker

Node 22 and MySQL 8 are enough: set up `apps/api/.env`, then

```bash
npm run setup && npm run build && npm run migrate
NODE_ENV=production npm start --prefix apps/api
```

With `NODE_ENV=production` the API also serves the built web app from `apps/web/dist`. Use a service
manager such as systemd to keep it running.
