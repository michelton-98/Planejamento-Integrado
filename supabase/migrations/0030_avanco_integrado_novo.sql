-- Módulo NOVO "Avanço Integrado" (Destilarias) — Fase I (RGE/GSE/SB END,
-- com baseline herdado da QUALISOLDA) e Fase II (GLM/SB END). Totalmente
-- independente do módulo antigo FORTYS/QUALISOLDA/Gestão Visual (tabelas
-- avanco_arquivos/avanco_indicadores/avanco_itens_tubulacao/avanco_itens_
-- equipamento, migrations 0016-0025) — aquelas tabelas e dados continuam
-- intactos, só fora da navegação (ver src/lib/ferramentas.jsx). Prefixo
-- "avint_" pra não colidir com o prefixo "avanco_" do módulo antigo.
--
-- "Fases"/"empresas"/"escopo esperado" (ver prompt original, item 1) vivem
-- só em src/lib/avintConfig.js — mesmo padrão de AVANCO_CONFIG em
-- avancoIntegradoConfig.js (módulo antigo): lista pequena, muda com
-- frequência (novas fases/empresas), não compensa migration a cada ajuste.
-- Toda carga de dados real (base de massas, baseline, avanços semanais)
-- acontece pela interface (aba Input) — NUNCA por seed SQL nesta migration.


-- CORREÇÃO (aplicada antes de rodar): a seção 4 (coluna + função
-- pode_gerenciar_avanco_integrado) foi movida para o INÍCIO, porque as
-- policies das seções 1-3 usam essa função e o Postgres exige que ela já
-- exista. Policies agora com "drop policy if exists" (script pode ser
-- rodado de novo sem erro).

-- ---------------------------------------------------------------------
-- 4) Permissão de gerenciamento (aba Input) — mesmo padrão de
--    pode_importar_rdos (migration 0015): padrão RESTRITO (só admin),
--    com liberação pontual pra usuário comum via "Personalizar Acesso".
-- ---------------------------------------------------------------------

alter table public.perfis
  add column if not exists pode_gerenciar_avanco_integrado boolean not null default false;

comment on column public.perfis.pode_gerenciar_avanco_integrado is
  'Libera a aba Input do módulo "Avanço Integrado" (base de massas, baseline QUALISOLDA, avanços semanais, tratativa de alertas) para um usuário comum, com as mesmas permissões de um admin nessa aba específica. Padrão false: só passa a valer quando a conta master marcar explicitamente. Só a conta master pode alterar (ver trigger restringir_ferramentas_permitidas_update, atualizado nesta migration).';

create or replace function public.pode_gerenciar_avanco_integrado()
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select coalesce(
    (select is_admin or pode_gerenciar_avanco_integrado from public.perfis where id = auth.uid()),
    false
  )
$$;

-- Amplia o trigger de proteção da personalização (migrations 0014/0015)
-- pra também cobrir esta coluna nova.
create or replace function public.restringir_ferramentas_permitidas()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (
    NEW.ferramentas_permitidas is distinct from OLD.ferramentas_permitidas
    or NEW.pode_importar_rdos is distinct from OLD.pode_importar_rdos
    or NEW.pode_gerenciar_avanco_integrado is distinct from OLD.pode_gerenciar_avanco_integrado
  ) and not public.is_master() then
    raise exception 'Só a conta master pode personalizar o acesso a ferramentas.';
  end if;
  return NEW;
end;
$$;

-- ---------------------------------------------------------------------
-- 1) Base de massas (catálogo de itens por fase, com histórico de revisões)
-- ---------------------------------------------------------------------

-- Cabeçalho de uma importação de "Base de massas da fase" (MC da SB END,
-- memoriais da QUALISOLDA, ...). Reimportar cria uma revisão NOVA
-- (preserva o histórico de avanços, que referenciam avint_itens.id da
-- revisão em que foram gravados) e desativa a revisão anterior da mesma
-- fase (ver ativarBaseMassas em src/lib/avintData.js — feito em 2 updates
-- na aplicação, não por trigger).
create table if not exists public.avint_bases_massas (
  id uuid primary key default gen_random_uuid(),
  fase text not null,
  revisao integer not null,
  origem text not null,
  -- Peso de etapa (Fabricação/Montagem) usado pra TODOS os itens de
  -- tubulação/suporte desta revisão — vem do próprio memorial de cálculo
  -- de origem (ver coluna "Fabricação"/"Montagem" da aba PONDERAÇÃO do MC
  -- SB END: 0.6/0.4; e os pesos 30/65/5 já embutidos no MC da QUALISOLDA,
  -- ver PESO_FABRICACAO/PESO_MONTAGEM/PESO_PINTURA em
  -- qualisoldaXlsxParse.js — aqui a pintura soma dentro de "montagem":
  -- 0.65 + 0.05 = 0.7). NÃO é um valor universal fixo: cada fase herda o
  -- peso do seu memorial de origem (ver "Decisões tomadas" no resumo).
  peso_fabricacao numeric not null default 0.6,
  peso_montagem numeric not null default 0.4,
  ativa boolean not null default true,
  importado_por uuid references auth.users (id) on delete set null,
  importado_por_nome text,
  importado_por_email text,
  totais jsonb,
  criado_em timestamptz not null default now(),
  unique (fase, revisao)
);

create index if not exists avint_bases_massas_fase_idx on public.avint_bases_massas (fase, ativa);

alter table public.avint_bases_massas enable row level security;

drop policy if exists "Aprovados podem ler avint_bases_massas" on public.avint_bases_massas;
create policy "Aprovados podem ler avint_bases_massas"
  on public.avint_bases_massas for select to authenticated
  using (public.is_approved());

drop policy if exists "Quem gerencia Avanço Integrado pode inserir avint_bases_massas" on public.avint_bases_massas;
create policy "Quem gerencia Avanço Integrado pode inserir avint_bases_massas"
  on public.avint_bases_massas for insert to authenticated
  with check (public.pode_gerenciar_avanco_integrado());

drop policy if exists "Quem gerencia Avanço Integrado pode atualizar avint_bases_massas" on public.avint_bases_massas;
create policy "Quem gerencia Avanço Integrado pode atualizar avint_bases_massas"
  on public.avint_bases_massas for update to authenticated
  using (public.pode_gerenciar_avanco_integrado())
  with check (public.pode_gerenciar_avanco_integrado());

drop policy if exists "Quem gerencia Avanço Integrado pode excluir avint_bases_massas" on public.avint_bases_massas;
create policy "Quem gerencia Avanço Integrado pode excluir avint_bases_massas"
  on public.avint_bases_massas for delete to authenticated
  using (public.pode_gerenciar_avanco_integrado());

-- Itens da base de massas (uma linha por isométrico/suporte-resumo/
-- equipamento), presos a UMA revisão (avint_bases_massas) — reimportar
-- não mexe nos itens de revisões antigas, só cria itens novos pra
-- revisão nova.
create table if not exists public.avint_itens (
  id uuid primary key default gen_random_uuid(),
  base_id uuid not null references public.avint_bases_massas (id) on delete cascade,
  fase text not null,
  chave_normalizada text not null,
  nome text not null,
  tipo text not null check (tipo in ('tubulacao', 'suporte', 'equipamento')),
  material text check (material in ('carbono', 'inox')),
  diametro numeric,
  faixa text check (faixa in ('ate18', 'maior18')),
  categoria_equipamento text check (categoria_equipamento in ('torre', 'equipamento')),
  grupo_sistema text,
  massa_kg numeric not null,
  criado_em timestamptz not null default now()
);

create index if not exists avint_itens_base_id_idx on public.avint_itens (base_id);
create index if not exists avint_itens_fase_chave_idx on public.avint_itens (fase, chave_normalizada);

alter table public.avint_itens enable row level security;

drop policy if exists "Aprovados podem ler avint_itens" on public.avint_itens;
create policy "Aprovados podem ler avint_itens"
  on public.avint_itens for select to authenticated
  using (public.is_approved());

drop policy if exists "Quem gerencia Avanço Integrado pode inserir avint_itens" on public.avint_itens;
create policy "Quem gerencia Avanço Integrado pode inserir avint_itens"
  on public.avint_itens for insert to authenticated
  with check (public.pode_gerenciar_avanco_integrado());

drop policy if exists "Quem gerencia Avanço Integrado pode excluir avint_itens" on public.avint_itens;
create policy "Quem gerencia Avanço Integrado pode excluir avint_itens"
  on public.avint_itens for delete to authenticated
  using (public.pode_gerenciar_avanco_integrado());

-- ---------------------------------------------------------------------
-- 2) Envios (avanço semanal por empresa + baseline QUALISOLDA)
-- ---------------------------------------------------------------------

-- Cabeçalho de um envio — "Avanço semanal (XML do MS Project)" ou
-- "Baseline QUALISOLDA". O arquivo em si NUNCA é armazenado (lido no
-- navegador, só os dados extraídos são gravados — ver item 2 do prompt
-- original); aqui só metadados + totais.
create table if not exists public.avint_envios (
  id uuid primary key default gen_random_uuid(),
  fase text not null,
  tipo_envio text not null check (tipo_envio in ('semanal', 'baseline_qualisolda')),
  empresa text not null,
  data_referencia date not null,
  nome_arquivo text not null,
  tamanho_bytes bigint,
  itens_lidos integer,
  itens_casados integer,
  itens_nao_casados integer,
  massa_realizada_kg numeric,
  aderencia_percentual numeric,
  -- Reenvio da mesma Fase+Empresa+Data (semanal) ou da mesma Fase
  -- (baseline) SUBSTITUI o anterior: o antigo vira ativo=false e ganha
  -- substituido_por, o novo nasce ativo=true (ver enviarAvanco em
  -- src/lib/avintData.js). Excluir (admin) também só marca ativo=false —
  -- histórico nunca é apagado de verdade.
  ativo boolean not null default true,
  substituido_por uuid references public.avint_envios (id) on delete set null,
  enviado_por uuid references auth.users (id) on delete set null,
  enviado_por_nome text,
  enviado_por_email text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

-- Só 1 envio semanal ATIVO por Fase+Empresa+Data; só 1 baseline ATIVO por
-- Fase (a QUALISOLDA não tem "empresa" variável — sempre ela mesma).
create unique index if not exists avint_envios_semanal_unico_idx
  on public.avint_envios (fase, empresa, data_referencia)
  where (tipo_envio = 'semanal' and ativo);

create unique index if not exists avint_envios_baseline_unico_idx
  on public.avint_envios (fase)
  where (tipo_envio = 'baseline_qualisolda' and ativo);

create index if not exists avint_envios_fase_idx on public.avint_envios (fase, data_referencia);
create index if not exists avint_envios_empresa_idx on public.avint_envios (fase, empresa);

create or replace function public.tocar_avint_envios_atualizado_em()
returns trigger
language plpgsql
as $$
begin
  new.atualizado_em = now();
  return new;
end;
$$;

drop trigger if exists avint_envios_atualizado_em on public.avint_envios;
create trigger avint_envios_atualizado_em
  before update on public.avint_envios
  for each row execute function public.tocar_avint_envios_atualizado_em();

alter table public.avint_envios enable row level security;

drop policy if exists "Aprovados podem ler avint_envios" on public.avint_envios;
create policy "Aprovados podem ler avint_envios"
  on public.avint_envios for select to authenticated
  using (public.is_approved());

drop policy if exists "Quem gerencia Avanço Integrado pode inserir avint_envios" on public.avint_envios;
create policy "Quem gerencia Avanço Integrado pode inserir avint_envios"
  on public.avint_envios for insert to authenticated
  with check (public.pode_gerenciar_avanco_integrado());

drop policy if exists "Quem gerencia Avanço Integrado pode atualizar avint_envios" on public.avint_envios;
create policy "Quem gerencia Avanço Integrado pode atualizar avint_envios"
  on public.avint_envios for update to authenticated
  using (public.pode_gerenciar_avanco_integrado())
  with check (public.pode_gerenciar_avanco_integrado());

drop policy if exists "Quem gerencia Avanço Integrado pode excluir avint_envios" on public.avint_envios;
create policy "Quem gerencia Avanço Integrado pode excluir avint_envios"
  on public.avint_envios for delete to authenticated
  using (public.pode_gerenciar_avanco_integrado());

-- Resultado por item/etapa de um envio — "reportado" (lido direto do
-- arquivo) e "considerado" (depois da regra dos 80% pra equipamentos, ver
-- item 1.4 do prompt original) + a massa realizada já calculada
-- (snapshot, não recalcula se a base de massas mudar depois).
create table if not exists public.avint_envio_itens (
  id uuid primary key default gen_random_uuid(),
  envio_id uuid not null references public.avint_envios (id) on delete cascade,
  item_id uuid references public.avint_itens (id) on delete set null,
  item_chave_bruta text not null,
  item_nome_bruto text not null,
  etapa text not null check (etapa in ('fabricacao', 'montagem')),
  percentual_reportado numeric,
  percentual_considerado numeric,
  massa_etapa_kg numeric,
  massa_realizada_kg numeric,
  criado_em timestamptz not null default now()
);

create index if not exists avint_envio_itens_envio_id_idx on public.avint_envio_itens (envio_id);
create index if not exists avint_envio_itens_item_id_idx on public.avint_envio_itens (item_id);

alter table public.avint_envio_itens enable row level security;

drop policy if exists "Aprovados podem ler avint_envio_itens" on public.avint_envio_itens;
create policy "Aprovados podem ler avint_envio_itens"
  on public.avint_envio_itens for select to authenticated
  using (public.is_approved());

drop policy if exists "Quem gerencia Avanço Integrado pode inserir avint_envio_itens" on public.avint_envio_itens;
create policy "Quem gerencia Avanço Integrado pode inserir avint_envio_itens"
  on public.avint_envio_itens for insert to authenticated
  with check (public.pode_gerenciar_avanco_integrado());

drop policy if exists "Quem gerencia Avanço Integrado pode excluir avint_envio_itens" on public.avint_envio_itens;
create policy "Quem gerencia Avanço Integrado pode excluir avint_envio_itens"
  on public.avint_envio_itens for delete to authenticated
  using (public.pode_gerenciar_avanco_integrado());

-- ---------------------------------------------------------------------
-- 3) Alertas
-- ---------------------------------------------------------------------

create table if not exists public.avint_alertas (
  id uuid primary key default gen_random_uuid(),
  fase text not null,
  tipo text not null check (tipo in ('multi_empresa', 'fora_escopo', 'nao_encontrado', 'regressao', 'sem_envio')),
  data_referencia date,
  envio_id uuid references public.avint_envios (id) on delete cascade,
  item_chave text,
  titulo text not null,
  descricao text,
  detalhes jsonb,
  status text not null default 'aberto' check (status in ('aberto', 'tratado')),
  tratado_por uuid references auth.users (id) on delete set null,
  tratado_por_nome text,
  tratado_em timestamptz,
  observacao_tratativa text,
  criado_em timestamptz not null default now()
);

create index if not exists avint_alertas_fase_status_idx on public.avint_alertas (fase, status);
create index if not exists avint_alertas_envio_id_idx on public.avint_alertas (envio_id);

alter table public.avint_alertas enable row level security;

drop policy if exists "Aprovados podem ler avint_alertas" on public.avint_alertas;
create policy "Aprovados podem ler avint_alertas"
  on public.avint_alertas for select to authenticated
  using (public.is_approved());

drop policy if exists "Quem gerencia Avanço Integrado pode inserir avint_alertas" on public.avint_alertas;
create policy "Quem gerencia Avanço Integrado pode inserir avint_alertas"
  on public.avint_alertas for insert to authenticated
  with check (public.pode_gerenciar_avanco_integrado());

drop policy if exists "Quem gerencia Avanço Integrado pode atualizar avint_alertas" on public.avint_alertas;
create policy "Quem gerencia Avanço Integrado pode atualizar avint_alertas"
  on public.avint_alertas for update to authenticated
  using (public.pode_gerenciar_avanco_integrado())
  with check (public.pode_gerenciar_avanco_integrado());

drop policy if exists "Quem gerencia Avanço Integrado pode excluir avint_alertas" on public.avint_alertas;
create policy "Quem gerencia Avanço Integrado pode excluir avint_alertas"
  on public.avint_alertas for delete to authenticated
  using (public.pode_gerenciar_avanco_integrado());

notify pgrst, 'reload schema';
