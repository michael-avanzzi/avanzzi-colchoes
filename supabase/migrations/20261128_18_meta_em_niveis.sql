-- Meta do dia do vendedor em níveis: aviso aos 100% e de novo aos 200%, 300%...
-- (chave meta:<dia>:<vendedor> para 100% e meta:<dia>:<vendedor>:x<n> acima).
create or replace function public.fn_reservar_avisos_vendas() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_hoje date := syscol.hoje();
  v_mes text := to_char(syscol.hoje(), 'YYYYMM');
  v_ini date := date_trunc('month', syscol.hoje())::date;
  v_meta_padrao numeric;
  v_lider record;
  v_anterior text;
  v_avisos jsonb := '[]'::jsonb;
  v_m record;
  v_md record;
  v_valor numeric;
  v_nivel int;
begin
  select nullif(valor, '')::numeric into v_meta_padrao from syscol.config where chave = 'meta_diaria_padrao';
  select * into v_md from syscol.meta_do_dia(v_hoje);

  -- Líder do mês
  select v.id, coalesce(pf.nome, initcap(lower(v.nome))) as nome, sum(s.valor) as valor
    into v_lider
  from syscol.vendas_por_vendedor s
  join syscol.vendedores v on v.id = s.vendedor_id and v.ativo
  left join public.perfis pf on pf.syscol_vendedor_id = v.id and pf.ativo
  where s.data_emissao between v_ini and v_hoje
  group by v.id, pf.nome, v.nome
  having sum(s.valor) > 0
  order by sum(s.valor) desc, v.id
  limit 1;

  select valor into v_anterior from syscol.estado where chave = 'lider_mes';
  if v_lider.id is not null then
    if v_anterior is not null and split_part(v_anterior, ':', 1) = v_mes and split_part(v_anterior, ':', 2) <> v_lider.id then
      insert into syscol.avisos_enviados (chave, tipo, vendedor_id, dados)
      values ('lider:' || v_mes || ':' || v_lider.id || ':' || extract(epoch from now())::bigint, 'lider', v_lider.id,
              jsonb_build_object('nome', v_lider.nome, 'valor', round(v_lider.valor, 2)))
      on conflict do nothing;
      v_avisos := v_avisos || jsonb_build_array(jsonb_build_object(
        'tipo', 'lider', 'vendedor_id', v_lider.id, 'nome', v_lider.nome, 'valor', round(v_lider.valor, 2)));
    end if;
    insert into syscol.estado (chave, valor, atualizado_em) values ('lider_mes', v_mes || ':' || v_lider.id, now())
    on conflict (chave) do update set valor = excluded.valor, atualizado_em = now();
  end if;

  -- Meta do dia
  for v_m in
    with dia as (
      select vendedor_id, sum(valor) as valor from syscol.vendas_por_vendedor
      where data_emissao = v_hoje group by vendedor_id
    )
    select x.id, x.nome, x.valor, x.meta
    from (
      select v.id, coalesce(pf.nome, initcap(lower(v.nome))) as nome, round(d.valor, 2) as valor,
             coalesce(mv.meta_diaria,
                      case when pf.papel::text = 'vendedor' then coalesce(v_md.meta_dia_vendedor, v_meta_padrao) end) as meta
      from dia d
      join syscol.vendedores v on v.id = d.vendedor_id and v.ativo
      left join public.perfis pf on pf.syscol_vendedor_id = v.id and pf.ativo
      left join syscol.metas_vendedor mv on mv.vendedor_id = v.id
    ) x
    where x.meta > 0 and x.valor >= x.meta
  loop
    -- Nível: 1 = 100% da meta, 2 = 200%... Os níveis abaixo ficam marcados sem
    -- aviso (quem pula direto para 200% recebe um aviso só; venda cancelada que
    -- baixa o nível não repete o aviso).
    v_nivel := floor(v_m.valor / v_m.meta)::int;
    insert into syscol.avisos_enviados (chave, tipo, vendedor_id, dados)
    select 'meta:' || v_hoje || ':' || v_m.id || case when n > 1 then ':x' || n else '' end, 'meta', v_m.id,
           jsonb_build_object('nome', v_m.nome, 'nivel', n, 'silencioso', true)
    from generate_series(1, v_nivel - 1) n
    on conflict do nothing;
    insert into syscol.avisos_enviados (chave, tipo, vendedor_id, dados)
    values ('meta:' || v_hoje || ':' || v_m.id || case when v_nivel > 1 then ':x' || v_nivel else '' end, 'meta', v_m.id,
            jsonb_build_object('nome', v_m.nome, 'valor', v_m.valor, 'meta', v_m.meta, 'nivel', v_nivel))
    on conflict do nothing;
    if found then
      v_avisos := v_avisos || jsonb_build_array(jsonb_build_object(
        'tipo', 'meta', 'vendedor_id', v_m.id, 'nome', v_m.nome, 'valor', v_m.valor, 'meta', v_m.meta, 'nivel', v_nivel));
    end if;
  end loop;

  -- Meta do dia da loja (vendas de hoje dos vendedores ativos, como no Ranking).
  if v_md.meta_dia_loja > 0 then
    select round(coalesce(sum(s.valor), 0), 2) into v_valor
    from syscol.vendas_por_vendedor s
    join syscol.vendedores v on v.id = s.vendedor_id and v.ativo
    where s.data_emissao = v_hoje;
    if v_valor >= v_md.meta_dia_loja then
      insert into syscol.avisos_enviados (chave, tipo, dados)
      values ('loja_dia:' || v_hoje, 'loja_dia', jsonb_build_object('valor', v_valor, 'meta', v_md.meta_dia_loja))
      on conflict do nothing;
      if found then
        v_avisos := v_avisos || jsonb_build_array(jsonb_build_object(
          'tipo', 'loja_dia', 'vendedor_id', '', 'nome', 'Loja', 'valor', v_valor, 'meta', v_md.meta_dia_loja));
      end if;
    end if;
  end if;

  -- Meta do mês da loja (mesma soma do Ranking: pedidos não cancelados do mês).
  if v_md.meta_mes > 0 then
    select round(coalesce(sum(p.valor_venda), 0), 2) into v_valor
    from syscol.pedidos p
    where not syscol.cancelado(p) and p.data_emissao between v_ini and v_hoje;
    if v_valor >= v_md.meta_mes then
      insert into syscol.avisos_enviados (chave, tipo, dados)
      values ('loja_mes:' || v_mes, 'loja_mes', jsonb_build_object('valor', v_valor, 'meta', v_md.meta_mes))
      on conflict do nothing;
      if found then
        v_avisos := v_avisos || jsonb_build_array(jsonb_build_object(
          'tipo', 'loja_mes', 'vendedor_id', '', 'nome', 'Loja', 'valor', v_valor, 'meta', v_md.meta_mes));
      end if;
    end if;
  end if;

  return v_avisos;
end $$;
