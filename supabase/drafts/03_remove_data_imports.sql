-- План 11. Выполнять после 01_ielts_schema.sql.
begin;

set local lock_timeout = '5s';

do $migration$
declare
    original_definition text := pg_get_functiondef('ielts_private.write(text,jsonb)'::regprocedure);
    import_branch constant text := $pattern$[[:space:]]+when p_action = 'data[.]import' then[[:space:]]+return ielts_private[.]write_import[(]v_user, p_data[)];$pattern$;
    new_definition text;
begin
    if to_regclass('public.data_imports') is null
        and to_regprocedure('ielts_private.write_import(uuid,jsonb)') is null
        and strpos(original_definition, 'data.import') = 0
        and strpos(original_definition, 'write_import') = 0 then
        return;
    end if;

    lock table public.data_imports in access exclusive mode;
    if exists (select 1 from public.data_imports) then
        raise exception 'public.data_imports contains records';
    end if;

    -- Сохраняем установленную функцию записи, убирая только ветку импорта.
    new_definition := regexp_replace(original_definition, import_branch, '');
    if new_definition = original_definition
        or strpos(new_definition, 'data.import') > 0
        or strpos(new_definition, 'write_import') > 0 then
        raise exception 'Unexpected data.import branch in ielts_private.write';
    end if;

    execute new_definition;
    drop function ielts_private.write_import(uuid, jsonb) restrict;
    drop table public.data_imports restrict;
end;
$migration$;

commit;
