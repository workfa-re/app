-- Private, transient typing events are only available inside a writable direct chat.
create policy direct_chat_typing_receive on realtime.messages
for select to authenticated using (
    extension = 'broadcast' and exists (
        select 1 from public.chat_direct_threads t
        where (select realtime.topic()) = 'direct:' || t.id::text
          and (select auth.uid()) in (t.person_a, t.person_b) and not (t.blocked_a or t.blocked_b)
    )
);
create policy direct_chat_typing_send on realtime.messages
for insert to authenticated with check (
    extension = 'broadcast' and exists (
        select 1 from public.chat_direct_threads t
        where (select realtime.topic()) = 'direct:' || t.id::text
          and (select auth.uid()) in (t.person_a, t.person_b) and not (t.blocked_a or t.blocked_b)
    )
);
