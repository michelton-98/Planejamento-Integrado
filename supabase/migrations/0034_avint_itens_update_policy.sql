-- Corrige uma lacuna achada ao implementar o split Torre/Bandejas (ver
-- pedido "Ajuste no casamento dos CRs + Bandejas", item 3a): a migration
-- 0030 criou policies de SELECT/INSERT/DELETE pra avint_itens, mas
-- esqueceu o UPDATE — com RLS habilitado e nenhuma policy de UPDATE, todo
-- UPDATE nessa tabela é silenciosamente filtrado pra 0 linhas (sem erro
-- visível pro cliente), o que fez a renomeação de um item existente pra
-- "<TAG> – Torre" não ter efeito nenhum (só o INSERT da metade "Bandejas"
-- foi gravado, duplicando a massa da parte de bandejas no total).
--
-- Mesmo padrão de permissão já usado nas outras 3 operações desta tabela
-- (pode_gerenciar_avanco_integrado) — "drop policy if exists" pra poder
-- rodar de novo sem erro.

drop policy if exists "Quem gerencia Avanço Integrado pode atualizar avint_itens" on public.avint_itens;
create policy "Quem gerencia Avanço Integrado pode atualizar avint_itens"
  on public.avint_itens for update to authenticated
  using (public.pode_gerenciar_avanco_integrado())
  with check (public.pode_gerenciar_avanco_integrado());

notify pgrst, 'reload schema';
