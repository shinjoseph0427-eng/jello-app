# Moderation runbook (Supabase SQL editor)

Requires migration `20261220004800_report_takedowns`. Run in the SQL editor of the Jello-app project.

## 1. What needs review
```sql
select t.storage_path, t.status, t.report_count, t.created_at,
       split_part(t.storage_path, '/', 1)::uuid as owner_id, p.display_name, p.username,
       (select string_agg(distinct r.reason, ', ') from public.reports r
         left join public.group_posts g on g.id = r.group_post_id
         left join public.together_contributions c on c.id = r.together_contribution_id
         left join public.chain_contributions x on x.id = r.chain_contribution_id
        where coalesce(g.storage_path, c.storage_path, x.storage_path) = t.storage_path) as reasons
from public.media_takedowns t
left join public.profiles p on p.id = split_part(t.storage_path, '/', 1)::uuid
where t.status = 'hidden'
order by t.created_at;
```
Single reports (not yet hidden for everyone):
```sql
select storage_path, count(*) reports, max(created_at) last_report
from public.media_reports group by storage_path order by last_report desc limit 50;
```

## 2. Look at a clip
Dashboard → Storage → `jello-clips` → open the path → "Get URL".

## 3. Decide
Keep it (it's fine):
```sql
update public.media_takedowns set status = 'restored', reviewed_at = now(), review_note = 'ok'
where storage_path = '<path>';
```
Remove it everywhere (rows + files):
```sql
update public.media_takedowns set status = 'removed', reviewed_at = now(), review_note = '<why>' where storage_path = '<path>';
delete from public.group_posts where storage_path = '<path>';
delete from public.together_contributions where storage_path = '<path>';
delete from public.chain_contributions where storage_path = '<path>';
delete from storage.objects where bucket_id = 'jello-clips'
  and name in ('<path>', regexp_replace('<path>', '\.mp4$', '.jpg'));
```
(Removing a Thread clip leaves a gap in positions; the album simply shows one fewer moment.)

## 4. Suspend an account
```sql
-- blocks sign-in and token refresh; existing sessions end within the JWT lifetime (≤1 h)
update auth.users set banned_until = 'infinity' where id = '<user id>';
-- undo
update auth.users set banned_until = null where id = '<user id>';
```
To also stop their videos immediately, hide all of them:
```sql
insert into public.media_takedowns(storage_path, status, review_note)
select video_path, 'removed', 'account suspended' from public.clip_verifications where owner_id = '<user id>'
on conflict (storage_path) do update set status = 'removed';
```

## 5. Emergency switch (all video sharing off, testers keep access)
```sql
update public.video_sharing_settings set testers_only = true;
```
