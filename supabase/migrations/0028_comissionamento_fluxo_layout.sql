-- Complemento ao módulo "Comissionamento" (migration 0026): estrutura de
-- layout que faltava pra renderizar o fluxograma com a mesma sequência
-- visual do arquivo de referência — cabeçalhos de seção, faixas de fundo
-- e as setas/linhas de conexão entre os blocos. Schema genérico, pensado
-- pra qualquer setor futuro, não só Destilaria/Fábrica de Óleo (ver
-- migration 0029 pra carga inicial restrita a esses 2).
--
-- Investigação no arquivo de referência (Controle_Comissionamento_ROO_v2.03.html,
-- dentro de FLOWS): cada fluxo tem 3 arrays independentes entre si — não
-- existe, na fonte original, um vínculo formal de "nó pertence à banda X"
-- nem uma lista simbólica "nó A conecta no nó B":
--  - `labels`: textos livres posicionados (x, y, cor, tamanho) — na
--    prática título de seção na maioria dos casos, mas também legendas de
--    cor das setas e notas de rodapé (ex. "CAMINHOS (setas coloridas):",
--    "▬▶ Xarope") — sem tipo/categoria própria na fonte, por isso tudo
--    cai em comiss_fluxo_rotulos, sem distinguir "é título de seção" de
--    "é legenda".
--  - `zones`: faixas horizontais (y0/y1) só pro fundo alternado
--    claro/branco — sem rótulo embutido (o rótulo visualmente "da faixa"
--    é, na verdade, um `label` solto que calha de ficar no topo dela).
--  - `paths`: cada seta/linha já vem como um caminho SVG pronto (comandos
--    M/H/V com coordenadas absolutas), sem apontar pra nenhum nó por id.
--    Mesmo padrão de RLS das demais tabelas do módulo (0026): ferramenta
--    aberta a qualquer usuário aprovado.

create table if not exists public.comiss_fluxo_rotulos (
  id uuid primary key default gen_random_uuid(),
  fluxo_id uuid not null references public.comiss_fluxogramas (id) on delete cascade,
  texto text not null,
  x numeric not null,
  y numeric not null,
  cor text,
  tamanho_fonte numeric,
  ordem int,
  criado_em timestamptz not null default now()
);

create index if not exists comiss_fluxo_rotulos_fluxo_id_idx on public.comiss_fluxo_rotulos (fluxo_id);

alter table public.comiss_fluxo_rotulos enable row level security;

create policy "Aprovados podem ler comiss_fluxo_rotulos"
  on public.comiss_fluxo_rotulos for select to authenticated using (public.is_approved());
create policy "Aprovados podem inserir comiss_fluxo_rotulos"
  on public.comiss_fluxo_rotulos for insert to authenticated with check (public.is_approved());
create policy "Aprovados podem atualizar comiss_fluxo_rotulos"
  on public.comiss_fluxo_rotulos for update to authenticated using (public.is_approved()) with check (public.is_approved());
create policy "Aprovados podem excluir comiss_fluxo_rotulos"
  on public.comiss_fluxo_rotulos for delete to authenticated using (public.is_approved());

-- Faixas de fundo (y0/y1), só decorativas — sem rótulo próprio (ver
-- comiss_fluxo_rotulos pros títulos visuais). `alternada` replica a
-- listra clara/branco do original (campo `alt` na fonte).
create table if not exists public.comiss_fluxo_zonas (
  id uuid primary key default gen_random_uuid(),
  fluxo_id uuid not null references public.comiss_fluxogramas (id) on delete cascade,
  y0 numeric not null,
  y1 numeric not null,
  alternada boolean not null default false,
  ordem int,
  criado_em timestamptz not null default now()
);

create index if not exists comiss_fluxo_zonas_fluxo_id_idx on public.comiss_fluxo_zonas (fluxo_id);

alter table public.comiss_fluxo_zonas enable row level security;

create policy "Aprovados podem ler comiss_fluxo_zonas"
  on public.comiss_fluxo_zonas for select to authenticated using (public.is_approved());
create policy "Aprovados podem inserir comiss_fluxo_zonas"
  on public.comiss_fluxo_zonas for insert to authenticated with check (public.is_approved());
create policy "Aprovados podem atualizar comiss_fluxo_zonas"
  on public.comiss_fluxo_zonas for update to authenticated using (public.is_approved()) with check (public.is_approved());
create policy "Aprovados podem excluir comiss_fluxo_zonas"
  on public.comiss_fluxo_zonas for delete to authenticated using (public.is_approved());

-- Conexões (setas/linhas) entre blocos. `caminho_svg` é a representação
-- autoritativa pro desenho (o "d" do <path>, comandos M/H/V/L com
-- coordenadas absolutas dentro do canvas largura x altura do fluxograma)
-- — garante fidelidade visual mesmo quando a inferência abaixo não
-- resolve. `nodo_origem_id`/`nodo_destino_id` são inferidos geometricamente
-- (ponta inicial/final do caminho dentro da caixa de um nó de topo, só
-- nós sem no_pai_id) — apoio pra eventual navegação/destaque "quem conecta
-- com quem" na interface; ficam nulos quando a ponta não encosta em
-- nenhum nó carregado.
create table if not exists public.comiss_fluxo_conexoes (
  id uuid primary key default gen_random_uuid(),
  fluxo_id uuid not null references public.comiss_fluxogramas (id) on delete cascade,
  caminho_svg text not null,
  com_seta boolean not null default true,
  estilo text,
  nodo_origem_id uuid references public.comiss_nos (id) on delete set null,
  nodo_destino_id uuid references public.comiss_nos (id) on delete set null,
  ordem int,
  criado_em timestamptz not null default now()
);

create index if not exists comiss_fluxo_conexoes_fluxo_id_idx on public.comiss_fluxo_conexoes (fluxo_id);
create index if not exists comiss_fluxo_conexoes_nodo_origem_id_idx on public.comiss_fluxo_conexoes (nodo_origem_id);
create index if not exists comiss_fluxo_conexoes_nodo_destino_id_idx on public.comiss_fluxo_conexoes (nodo_destino_id);

alter table public.comiss_fluxo_conexoes enable row level security;

create policy "Aprovados podem ler comiss_fluxo_conexoes"
  on public.comiss_fluxo_conexoes for select to authenticated using (public.is_approved());
create policy "Aprovados podem inserir comiss_fluxo_conexoes"
  on public.comiss_fluxo_conexoes for insert to authenticated with check (public.is_approved());
create policy "Aprovados podem atualizar comiss_fluxo_conexoes"
  on public.comiss_fluxo_conexoes for update to authenticated using (public.is_approved()) with check (public.is_approved());
create policy "Aprovados podem excluir comiss_fluxo_conexoes"
  on public.comiss_fluxo_conexoes for delete to authenticated using (public.is_approved());
