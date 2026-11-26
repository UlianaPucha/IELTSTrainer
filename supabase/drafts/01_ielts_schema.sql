-- Черновик для согласования. Рассчитан на пустой тестовый проект Supabase.
-- В Data API доступна схема public. Схема ielts_private остаётся закрытой.
-- Auth настраивается отдельно. Учебный контент загружается после создания схемы.

begin;

create schema ielts_private;
revoke all on schema ielts_private from public, anon, authenticated;

create table public.passages (
    id text primary key,
    position integer not null unique check (position > 0),
    title text not null check (btrim(title) <> ''),
    topic text not null check (btrim(topic) <> ''),
    paragraphs text[] not null check (cardinality(paragraphs) > 0),
    words jsonb not null check (jsonb_typeof(words) = 'array')
);

create table public.questions (
    passage_id text not null references public.passages (id),
    question_id text not null,
    position integer not null check (position > 0),
    question_text text not null check (btrim(question_text) <> ''),
    options text[] not null check (
        array_ndims(options) = 1 and array_lower(options, 1) = 1
        and cardinality(options) = 4 and array_position(options, null) is null
    ),
    primary key (passage_id, question_id),
    unique (passage_id, position)
);

create table ielts_private.answer_keys (
    passage_id text not null,
    question_id text not null,
    correct_option integer not null check (correct_option between 0 and 3),
    primary key (passage_id, question_id),
    foreign key (passage_id, question_id)
        references public.questions (passage_id, question_id) on delete cascade
);

create table public.vocab_entries (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users (id) on delete cascade,
    word text not null check (word <> '' and word = lower(btrim(word))),
    translation text not null check (btrim(translation) <> ''),
    example text not null,
    passage_id text not null references public.passages (id),
    status text not null default 'learning' check (status in ('learning', 'known')),
    added_at timestamptz not null default now(),
    unique (user_id, word),
    unique (user_id, id)
);

create table public.reading_drafts (
    user_id uuid not null references auth.users (id) on delete cascade,
    passage_id text not null references public.passages (id),
    answers jsonb not null default '{}'::jsonb check (jsonb_typeof(answers) = 'object'),
    checked_at timestamptz,
    score integer,
    total integer,
    correct_options jsonb,
    revision uuid not null default gen_random_uuid(),
    primary key (user_id, passage_id),
    check (
        (checked_at is null and score is null and total is null and correct_options is null)
        or (checked_at is not null and score is not null and total is not null
            and correct_options is not null and jsonb_typeof(correct_options) = 'object'
            and total > 0 and score between 0 and total)
    )
);

create table public.passage_results (
    user_id uuid not null references auth.users (id) on delete cascade,
    passage_id text not null references public.passages (id),
    total integer not null check (total > 0),
    best integer check (best between 0 and total),
    last_at timestamptz,
    legacy_best integer check (legacy_best between 0 and total),
    legacy_last_at timestamptz,
    primary key (user_id, passage_id),
    check ((best is null) = (last_at is null)),
    check ((legacy_best is null) = (legacy_last_at is null)),
    check (best is not null or legacy_best is not null)
);

create table public.user_view (
    user_id uuid primary key references auth.users (id) on delete cascade,
    screen text not null check (screen in ('list', 'reading', 'vocab', 'cards')),
    passage_id text references public.passages (id),
    updated_at timestamptz not null default now(),
    check (screen <> 'reading' or passage_id is not null)
);

create table public.card_sessions (
    user_id uuid primary key references auth.users (id) on delete cascade,
    answered integer not null default 0 check (answered >= 0),
    known integer not null default 0 check (known between 0 and answered),
    revision uuid not null default gen_random_uuid()
);

create table public.card_session_items (
    user_id uuid not null references public.card_sessions (user_id) on delete cascade,
    position integer not null check (position > 0),
    word_id uuid not null,
    primary key (user_id, position),
    unique (user_id, word_id),
    foreign key (user_id, word_id) references public.vocab_entries (user_id, id) on delete cascade
);

create table public.data_imports (
    user_id uuid not null references auth.users (id) on delete cascade,
    source_kind text not null check (source_kind in ('mock', 'pre_auth')),
    source_id text not null check (char_length(btrim(source_id)) between 1 and 200),
    decision text not null check (decision in ('imported', 'skipped')),
    processed_at timestamptz not null default now(),
    primary key (user_id, source_kind, source_id)
);

-- Сначала убираем возможные стандартные гранты Data API на новые объекты.
revoke all on table public.passages, public.questions, public.vocab_entries,
    public.reading_drafts, public.passage_results, public.user_view,
    public.card_sessions, public.card_session_items, public.data_imports
    from public, anon, authenticated;
revoke all on table ielts_private.answer_keys from public, anon, authenticated;

grant select on table public.passages, public.questions, public.vocab_entries,
    public.reading_drafts, public.passage_results, public.user_view,
    public.card_sessions, public.card_session_items, public.data_imports to authenticated;

alter table public.passages enable row level security;
alter table public.questions enable row level security;
alter table public.vocab_entries enable row level security;
alter table public.reading_drafts enable row level security;
alter table public.passage_results enable row level security;
alter table public.user_view enable row level security;
alter table public.card_sessions enable row level security;
alter table public.card_session_items enable row level security;
alter table public.data_imports enable row level security;
alter table ielts_private.answer_keys enable row level security;

create policy read_passages on public.passages for select to authenticated using (true);
create policy read_questions on public.questions for select to authenticated using (true);
create policy read_own_vocab on public.vocab_entries for select to authenticated
    using (user_id = (select auth.uid()));
create policy read_own_drafts on public.reading_drafts for select to authenticated
    using (user_id = (select auth.uid()));
create policy read_own_results on public.passage_results for select to authenticated
    using (user_id = (select auth.uid()));
create policy read_own_view on public.user_view for select to authenticated
    using (user_id = (select auth.uid()));
create policy read_own_card_session on public.card_sessions for select to authenticated
    using (user_id = (select auth.uid()));
create policy read_own_card_items on public.card_session_items for select to authenticated
    using (user_id = (select auth.uid()));
create policy read_own_imports on public.data_imports for select to authenticated
    using (user_id = (select auth.uid()));

create function ielts_private.save_view(p_user uuid, p_screen text, p_passage text)
returns jsonb
language sql set search_path = ''
as $$
    insert into public.user_view as saved (user_id, screen, passage_id)
    values (p_user, p_screen, p_passage)
    on conflict (user_id) do update
        set screen = excluded.screen, passage_id = excluded.passage_id, updated_at = now()
    returning to_jsonb(saved);
$$;

create function ielts_private.validate_answers(p_passage text, p_answers jsonb)
returns void
language plpgsql set search_path = ''
as $$
begin
    if jsonb_typeof(p_answers) is distinct from 'object' then
        raise exception 'invalid_answers' using errcode = '22023';
    end if;

    if exists (
        select 1
        from jsonb_each(p_answers) as answer(question_id, option_value)
        left join public.questions as q
            on q.passage_id = p_passage and q.question_id = answer.question_id
        where q.question_id is null or answer.option_value not in ('0', '1', '2', '3')
    ) then
        raise exception 'invalid_question_or_option' using errcode = '22023';
    end if;
end;
$$;

-- Вызывается только после проверки формы ответов.
create function ielts_private.grade(p_passage text, p_answers jsonb)
returns jsonb
language plpgsql set search_path = ''
as $$
declare
    v_total integer;
    v_key_count integer;
    v_answered integer;
    v_score integer;
    v_correct jsonb;
begin
    select count(*), count(k.correct_option), count(p_answers -> q.question_id),
        count(*) filter (where p_answers -> q.question_id = to_jsonb(k.correct_option)),
        jsonb_object_agg(q.question_id, k.correct_option)
    into v_total, v_key_count, v_answered, v_score, v_correct
    from public.questions as q
    left join ielts_private.answer_keys as k using (passage_id, question_id)
    where q.passage_id = p_passage;

    if v_total = 0 or v_key_count <> v_total then
        raise exception 'answer_key_incomplete' using errcode = '22023';
    end if;
    if v_answered <> v_total then
        raise exception 'answers_incomplete' using errcode = '22023';
    end if;

    return jsonb_build_object('score', v_score, 'total', v_total, 'correct_options', v_correct);
end;
$$;

create function ielts_private.write_reading(p_user uuid, p_action text, p_data jsonb)
returns jsonb
language plpgsql set search_path = ''
as $$
declare
    v_passage text := p_data ->> 'passage_id';
    v_revision uuid := (p_data ->> 'revision')::uuid;
    v_answers jsonb;
    v_grade jsonb;
    v_checked_at timestamptz;
    v_draft public.reading_drafts;
begin
    select * into v_draft from public.reading_drafts
    where user_id = p_user and passage_id = v_passage;

    if v_revision is distinct from v_draft.revision then
        raise exception 'reading_draft_changed' using errcode = 'P0001';
    end if;

    v_answers := coalesce(v_draft.answers, '{}'::jsonb);

    case p_action
        when 'reading.answer' then
            if v_draft.checked_at is not null then
                raise exception 'reading_already_checked' using errcode = 'P0001';
            end if;
            v_answers := v_answers || jsonb_build_object(p_data ->> 'question_id', p_data -> 'option');
            perform ielts_private.validate_answers(v_passage, v_answers);
        when 'reading.check' then
            if v_draft.checked_at is not null then
                return to_jsonb(v_draft);
            end if;
            v_grade := ielts_private.grade(v_passage, v_answers);
            v_checked_at := now();

            insert into public.passage_results as result (user_id, passage_id, total, best, last_at)
            values (p_user, v_passage, (v_grade ->> 'total')::integer,
                (v_grade ->> 'score')::integer, v_checked_at)
            on conflict (user_id, passage_id) do update
                set best = greatest(result.best, excluded.best), last_at = excluded.last_at;
        when 'reading.reset' then
            v_answers := '{}'::jsonb;
        else
            raise exception 'unknown_reading_action' using errcode = '22023';
    end case;

    insert into public.reading_drafts as draft (
        user_id, passage_id, answers, checked_at, score, total, correct_options
    ) values (
        p_user, v_passage, v_answers, v_checked_at, (v_grade ->> 'score')::integer,
        (v_grade ->> 'total')::integer, v_grade -> 'correct_options'
    )
    on conflict (user_id, passage_id) do update
        set answers = excluded.answers, checked_at = excluded.checked_at,
            score = excluded.score, total = excluded.total, correct_options = excluded.correct_options,
            revision = gen_random_uuid()
    returning draft.* into v_draft;

    return to_jsonb(v_draft);
end;
$$;

create function ielts_private.cards_state(p_user uuid)
returns jsonb
language sql set search_path = ''
as $$
    select to_jsonb(s) || jsonb_build_object('queue', coalesce((
        select jsonb_agg(i.word_id order by i.position)
        from public.card_session_items as i where i.user_id = s.user_id
    ), '[]'::jsonb))
    from public.card_sessions as s where s.user_id = p_user;
$$;

create function ielts_private.write_cards(p_user uuid, p_action text, p_data jsonb)
returns jsonb
language plpgsql set search_path = ''
as $$
declare
    v_session public.card_sessions;
    v_current_word uuid;
    v_revision uuid := (p_data ->> 'revision')::uuid;
    v_all_words boolean := coalesce((p_data ->> 'all_words')::boolean, false);
    v_is_known boolean;
begin
    select * into v_session from public.card_sessions where user_id = p_user;
    select word_id into v_current_word from public.card_session_items
    where user_id = p_user order by position limit 1;

    if p_action = 'cards.start' then
        if v_current_word is not null or v_session.answered > 0 then
            return ielts_private.cards_state(p_user);
        end if;
        if v_all_words and exists (
            select 1 from public.vocab_entries where user_id = p_user and status = 'learning'
        ) then
            raise exception 'learning_words_available' using errcode = 'P0001';
        end if;

        insert into public.card_sessions (user_id) values (p_user) on conflict do nothing;
        insert into public.card_session_items (user_id, position, word_id)
        select p_user, (row_number() over (order by added_at, id))::integer, id
        from public.vocab_entries where user_id = p_user and (v_all_words or status = 'learning');
        if not found then
            delete from public.card_sessions where user_id = p_user;
            return null;
        end if;

        return ielts_private.cards_state(p_user);
    end if;

    if v_session.user_id is null or v_revision is distinct from v_session.revision then
        raise exception 'card_session_changed' using errcode = 'P0001';
    end if;

    if p_action = 'cards.finish' then
        if v_current_word is not null or v_session.answered = 0 then
            raise exception 'card_session_incomplete' using errcode = 'P0001';
        end if;
        delete from public.card_sessions where user_id = p_user;
        perform ielts_private.save_view(p_user, 'vocab', (
            select passage_id from public.user_view where user_id = p_user
        ));
        return null;
    end if;

    v_is_known := (p_data ->> 'is_known')::boolean;
    if p_action <> 'cards.answer' or v_is_known is null or v_current_word is null
        or v_current_word is distinct from (p_data ->> 'word_id')::uuid then
        raise exception 'invalid_card_answer' using errcode = '22023';
    end if;

    update public.vocab_entries set status = case when v_is_known then 'known' else 'learning' end
    where user_id = p_user and id = v_current_word;
    delete from public.card_session_items where user_id = p_user and word_id = v_current_word;
    update public.card_sessions
    set answered = answered + 1, known = known + v_is_known::integer, revision = gen_random_uuid()
    where user_id = p_user;

    return ielts_private.cards_state(p_user);
end;
$$;

-- Поля переноса приведены к именам колонок. Даты передаются как строки ISO 8601.
-- Старые идентификаторы слов нужны только для восстановления очереди карточек.
create function ielts_private.write_import(p_user uuid, p_data jsonb)
returns jsonb
language plpgsql set search_path = ''
as $$
declare
    v_kind text := p_data ->> 'source_kind';
    v_source text := btrim(p_data ->> 'source_id');
    v_decision text := p_data ->> 'decision';
    v_payload jsonb := coalesce(p_data -> 'payload', '{}'::jsonb);
    v_email text;
    v_import public.data_imports;
    v_word record;
    v_word_id uuid;
    v_word_ids jsonb := '{}'::jsonb;
    v_draft record;
    v_grade jsonb;
    v_legacy_cards jsonb := v_payload -> 'cards';
begin
    if v_kind is null or v_kind not in ('mock', 'pre_auth')
        or v_source is null or char_length(v_source) not between 1 and 200
        or v_decision is null or v_decision not in ('imported', 'skipped') then
        raise exception 'invalid_import_source' using errcode = '22023';
    end if;

    select email into v_email from auth.users where id = p_user and email_confirmed_at is not null;
    if v_email is null or (v_kind = 'mock'
        and lower(btrim(p_data ->> 'source_email')) is distinct from lower(v_email)) then
        raise exception 'import_email_mismatch' using errcode = '42501';
    end if;

    select * into v_import from public.data_imports
    where user_id = p_user and source_kind = v_kind and source_id = v_source;
    if found then
        return to_jsonb(v_import);
    end if;

    if v_decision = 'imported' then
        if jsonb_typeof(v_payload) <> 'object' then
            raise exception 'invalid_import_payload' using errcode = '22023';
        end if;

        for v_word in
            select * from jsonb_to_recordset(coalesce(v_payload -> 'vocab', '[]'::jsonb)) as word (
                legacy_id text, word text, translation text, example text,
                passage_id text, status text, added_at timestamptz
            )
        loop
            insert into public.vocab_entries (user_id, word, translation, example, passage_id, status, added_at)
            values (p_user, lower(btrim(v_word.word)), v_word.translation, v_word.example,
                v_word.passage_id, v_word.status, v_word.added_at)
            on conflict (user_id, word) do nothing;

            select id into strict v_word_id from public.vocab_entries
            where user_id = p_user and word = lower(btrim(v_word.word));
            v_word_ids := v_word_ids || jsonb_build_object(v_word.legacy_id, v_word_id);
        end loop;

        -- Перенесённый балл хранится отдельно. Дубликаты по тексту объединяются.
        insert into public.passage_results as result (user_id, passage_id, total, legacy_best, legacy_last_at)
        select p_user, r.passage_id, r.total, max(r.best), max(r.last_at)
        from jsonb_to_recordset(coalesce(v_payload -> 'results', '[]'::jsonb)) as r (
            passage_id text, total integer, best integer, last_at timestamptz
        )
        where r.total > 0 and r.best between 0 and r.total and r.last_at is not null
            and r.total = (select count(*) from public.questions as q where q.passage_id = r.passage_id)
        group by r.passage_id, r.total
        on conflict (user_id, passage_id) do update
            set legacy_best = greatest(result.legacy_best, excluded.legacy_best),
                legacy_last_at = greatest(result.legacy_last_at, excluded.legacy_last_at);

        if v_kind = 'mock' then
            for v_draft in
                select * from jsonb_to_recordset(coalesce(v_payload -> 'drafts', '[]'::jsonb)) as draft (
                    passage_id text, answers jsonb, checked boolean
                )
            loop
                if exists (
                    select 1 from public.reading_drafts
                    where user_id = p_user and passage_id = v_draft.passage_id
                ) then continue;
                end if;

                perform ielts_private.validate_answers(v_draft.passage_id, v_draft.answers);
                v_grade := null;
                if v_draft.checked then
                    v_grade := ielts_private.grade(v_draft.passage_id, v_draft.answers);
                end if;
                insert into public.reading_drafts (
                    user_id, passage_id, answers, checked_at, score, total, correct_options
                ) values (
                    p_user, v_draft.passage_id, v_draft.answers, case when v_draft.checked then now() end,
                    (v_grade ->> 'score')::integer, (v_grade ->> 'total')::integer, v_grade -> 'correct_options'
                );
            end loop;

            if jsonb_typeof(v_payload -> 'view') = 'object' then
                insert into public.user_view (user_id, screen, passage_id)
                values (p_user, v_payload -> 'view' ->> 'screen', v_payload -> 'view' ->> 'passage_id')
                on conflict (user_id) do nothing;
            end if;

            if jsonb_typeof(v_legacy_cards) = 'object' and not exists (
                select 1 from public.card_sessions where user_id = p_user
            ) then
                insert into public.card_sessions (user_id, answered, known)
                values (p_user, (v_legacy_cards ->> 'answered')::integer, (v_legacy_cards ->> 'known')::integer);

                insert into public.card_session_items (user_id, position, word_id)
                select p_user, min(q.position)::integer, (v_word_ids ->> q.legacy_id)::uuid
                from jsonb_array_elements_text(v_legacy_cards -> 'queue') with ordinality as q(legacy_id, position)
                where v_word_ids ? q.legacy_id
                group by (v_word_ids ->> q.legacy_id)::uuid;

                if not found and (v_legacy_cards ->> 'answered')::integer = 0 then
                    delete from public.card_sessions where user_id = p_user;
                end if;
            end if;
        end if;
    end if;

    insert into public.data_imports (user_id, source_kind, source_id, decision)
    values (p_user, v_kind, v_source, v_decision)
    returning * into v_import;
    return to_jsonb(v_import);
end;
$$;

-- У функций ниже одна транзакция на запрос. Блокировка сериализует изменения
-- одного аккаунта, в том числе перенос и запись из нескольких вкладок.
create function ielts_private.write(p_action text, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
    v_user uuid := auth.uid();
    v_word text;
    v_saved jsonb;
begin
    if v_user is null then
        raise exception 'authentication_required' using errcode = '42501';
    end if;
    if jsonb_typeof(p_data) is distinct from 'object' then
        raise exception 'invalid_action_data' using errcode = '22023';
    end if;

    perform pg_advisory_xact_lock(hashtextextended('ielts:' || v_user::text, 0));

    case
        when p_action in ('reading.answer', 'reading.check', 'reading.reset') then
            return ielts_private.write_reading(v_user, p_action, p_data);
        when p_action in ('cards.start', 'cards.answer', 'cards.finish') then
            return ielts_private.write_cards(v_user, p_action, p_data);
        when p_action = 'vocab.add' then
            v_word := lower(btrim(p_data ->> 'word'));
            insert into public.vocab_entries (user_id, word, translation, example, passage_id)
            values (v_user, v_word, p_data ->> 'translation', p_data ->> 'example', p_data ->> 'passage_id')
            on conflict (user_id, word) do nothing;

            select to_jsonb(entry) into v_saved from public.vocab_entries as entry
            where entry.user_id = v_user and entry.word = v_word;
            return v_saved;
        when p_action = 'vocab.delete' then
            delete from public.vocab_entries where user_id = v_user and id = (p_data ->> 'id')::uuid;
            if found then
                update public.card_sessions set revision = gen_random_uuid() where user_id = v_user;
            end if;
            return null;
        when p_action = 'view.save' then
            return ielts_private.save_view(v_user, p_data ->> 'screen', p_data ->> 'passage_id');
        when p_action = 'data.import' then
            return ielts_private.write_import(v_user, p_data);
        else
            raise exception 'unknown_ielts_action' using errcode = '22023';
    end case;
end;
$$;

create function public.ielts_write(p_action text, p_data jsonb)
returns jsonb
language sql security invoker set search_path = ''
as $$
    select ielts_private.write(p_action, p_data);
$$;

revoke all on all functions in schema ielts_private from public, anon, authenticated;
revoke all on function public.ielts_write(text, jsonb) from public, anon, authenticated;
grant usage on schema ielts_private to authenticated;
grant execute on function ielts_private.write(text, jsonb) to authenticated;
grant execute on function public.ielts_write(text, jsonb) to authenticated;

commit;
