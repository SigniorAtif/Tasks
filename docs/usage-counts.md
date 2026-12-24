# Usage counts

The app counts a few things about itself, to answer one question: does the calendar work for two weeks of real classes without letting me down?

- **What:** opens, cancels, restores, semester swaps, days off, and "Something's wrong" reports.
- **Where:** the `app_events` table in the app's own database. Nothing is sent to anyone else.
- **Never in it:** a note's text or a class's title. A report holds the text typed into it.

An open is one launch of the app. Without a connection, the app keeps trying while it's open, and the open is dated when it arrives. One that starts and ends offline isn't counted. After an update the app reloads itself, which adds an open; `days_opened` doesn't change.

## Counts per week

Weeks start on Monday, in the time zone of the profile. `days_opened` is how many days of the week the app was opened on.

```sql
select e.user_id,
       date_trunc('week', e.at at time zone p.tzid)::date as week,
       count(distinct (e.at at time zone p.tzid)::date) filter (where e.name = 'open') as days_opened,
       count(*) filter (where e.name = 'open')     as opens,
       count(*) filter (where e.name = 'cancel')   as cancels,
       count(*) filter (where e.name = 'restore')  as restores,
       count(*) filter (where e.name = 'swap')     as swaps,
       count(*) filter (where e.name = 'days_off') as days_off,
       count(*) filter (where e.name = 'report')   as reports
from app_events e
join profile p on p.user_id = e.user_id
group by 1, 2
order by 1, 2;
```

The reports themselves:

```sql
select at, props->>'day' as day, props->>'occurrence' as occurrence, props->>'text' as text
from app_events
where name = 'report'
order by at;
```

Run them with `psql` as the database owner: row-level security shows the app's own role one user at a time.
