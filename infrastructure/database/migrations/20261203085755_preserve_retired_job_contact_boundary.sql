-- A legacy waiting-list entry is readable history, not an introduction to a permanent contact.
create or replace function public.chat_save_contact(p_application_id uuid,p_save boolean) returns void
language plpgsql security definer set search_path='' as $$
declare partner uuid:=public.chat_partner(p_application_id);
begin
  if partner is null then raise exception 'Kontakt nicht verfügbar.'; end if;
  if p_save then
    if exists(select 1 from public.applications where id=p_application_id and (status='waitlisted' or close_action='waitlist_retired')) then
      raise exception 'Dieser Kontakt hatte noch keinen gemeinsamen reservierten Job mit dir.';
    end if;
    insert into public.chat_saved_contacts(owner_id,contact_id) values(auth.uid(),partner) on conflict do nothing;
  else
    delete from public.chat_saved_contacts where owner_id=auth.uid() and contact_id=partner;
  end if;
end $$;