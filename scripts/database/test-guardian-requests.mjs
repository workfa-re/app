// Disposable database only. Use real consent creation and generated identities.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir } from "node:fs/promises";
import { createGuardianPaymentFixture } from "./guardian-payment-fixture.mjs";
import { asRole, quote } from "./payment-fixture.mjs";

const { execute, call, dispose, ids, consent, load } = await createGuardianPaymentFixture("jobbridge_service_test");
try {
    const files = await readdir(new URL("../../infrastructure/database/migrations/", import.meta.url));
    const experts = await load("20261215201147_tutoring_experts.sql");
    await execute("create schema ops_private; " + experts.slice(experts.indexOf("create function ops_private.subject_ok"), experts.indexOf("create table ops_private.expert_evidence")));
    const migration = await load(files.find(f => f.endsWith("_guardian_service_requests.sql")));
    await execute(`begin; ${migration} rollback;`);
    assert.equal((await execute("select to_regclass('guardian_private.service_requests') is null")).trim(), "t");
    await execute(`begin; ${migration} commit;`);
    await consent(ids.parent, ids.child);
    await consent(ids.otherParent, ids.second);
    const link = (await execute(`select id from guardian_relationships where child_id=${quote(ids.child)}`)).trim();
    const req = (actor, op, params = {}) => call("guardian_family_requests", [actor, link, op, JSON.stringify(params)]);
    const terms = { subject: "math", year: 9, cents: 1650 };
    for (const role of ["anon", "authenticated"]) {
        await assert.rejects(call("guardian_family_requests", [ids.parent, link, "list", "{}"], role, ids.parent), /permission denied/);
        await assert.rejects(execute(asRole(role, ids.child, "select * from guardian_private.service_requests")), /permission denied/);
    }
    assert.equal((await req(ids.parent, "create", terms)).error, "unavailable");
    assert.equal((await req(ids.child, "create", { ...terms, cents: -100 })).error, "unavailable");
    assert.equal((await req(ids.child, "create", { ...terms, subject: "other" })).error, "unavailable");
    const concurrent = await Promise.all([req(ids.child, "create", terms), req(ids.child, "create", terms)]);
    assert.equal(concurrent.filter(r => r.error === "duplicate").length, 1);
    const added = concurrent.find(r => !r.error);
    assert.equal(added.recipient, "parent@guardian-fixture.invalid");
    assert.equal(added.items.length, 1);
    const id = added.changed;
    assert.equal((await req(ids.child, "resend", { id })).error, "retry");
    assert.equal((await req(ids.child, "approve", { id })).error, "changed");
    assert.equal((await req(ids.otherParent, "list")).error, "unavailable");
    assert.equal((await req(ids.otherParent, "approve", { id })).error, "unavailable");
    assert.equal((await req(ids.parent, "list")).recipient, null);
    const prepare = actor => call("guardian_family_requests", [actor, null, "prepare", JSON.stringify({id})]);
    assert.equal((await prepare(ids.parent)).error, "unavailable");
    assert.equal((await req(ids.parent, "approve", { id })).recipient, "child@guardian-fixture.invalid");
    assert.equal((await prepare(ids.child)).error, "unavailable");
    assert.equal((await prepare(ids.otherParent)).error, "unavailable");
    assert.deepEqual(await prepare(ids.parent), {subject:"math",level:9,cents:1650});
    assert.equal((await req(ids.parent, "decline", { id })).error, "changed");
    assert.equal((await req(ids.child, "list")).items[0].status, "approved");
    assert.equal((await req(ids.parent, "revoke", { id })).items[0].status, "revoked");
    assert.equal((await prepare(ids.parent)).error, "unavailable");
    const declined = (await req(ids.child, "create", terms)).changed;
    assert.equal((await req(ids.parent, "decline", { id: declined })).items[0].status, "declined");
    const cancelled = (await req(ids.child, "create", terms)).changed;
    assert.equal((await req(ids.child, "cancel", { id: cancelled })).items[0].status, "cancelled");
    const expired = (await req(ids.child, "create", terms)).changed;
    await execute("update guardian_private.service_requests set expires_at=now()-interval '1 minute'");
    assert.equal((await req(ids.parent, "approve", { id: expired })).error, "unavailable");
    assert.equal((await req(ids.child, "list")).items[0].status, "expired");
    const last = (await req(ids.child, "create", terms)).changed;
    assert.equal((await req(ids.child, "create", { ...terms, subject: "art" })).error, "limit");
    await execute(`update guardian_consents set status='revoked', revoked_at=now() where child_id=${quote(ids.child)}`);
    assert.equal((await req(ids.parent, "approve", { id: last })).error, "unavailable");
    assert.equal((await req(ids.child, "list")).error, "unavailable");

    // Exercise the new wrapper with a minimal profile writer in this fixture.
    const market = randomUUID();
    await execute(`create table public.regions_live(id uuid, city text, postal_code text, is_live boolean);
        insert into regions_live values('${market}','Rheinbach','53359',true);
        alter table profiles add column if not exists market_id uuid, add column if not exists lat double precision,
          add column if not exists lng double precision, add column if not exists street text,
          add column if not exists house_number text, add column if not exists zip text;
        grant select on regions_live,profiles to authenticated;
        grant update(street,house_number,lat,lng,zip) on profiles to authenticated;
        create or replace function public.complete_profile_onboarding(text,date,text,uuid,public.account_type,public.provider_kind,text,text,text)
          returns jsonb language sql security definer as $$
          update public.profiles set market_id=$4 where id=auth.uid(); select '{"ok":true}'::jsonb; $$;`);
    const save = street => call("complete_youth_onboarding", ["Name Beispiel", "2010-01-02", "Rheinbach", market, street, "53359", 50.626, 6.949], "authenticated", ids.child);
    assert.equal((await save("Hauptstraße 23")).error, "invalid_street");
    assert.equal((await save("Hauptstraße")).ok, true);
    assert.equal((await execute(`select count(*) from profiles where street='Hauptstraße' and house_number is null and lat=50.626 and lng=6.949 and id='${ids.child}'`)).trim(), "1");
    console.log("Family service requests, concurrent decisions, consent boundary and street onboarding passed");
} finally { await dispose(); }
