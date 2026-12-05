# Ranking de vendas (Syscol)

Página **Ranking** do app (`/ranking`) e tela cheia para a TV da sala de vendas (`/ranking/tv`), com os pedidos de venda do Syscol (ERP da Fábrica de Sistemas).

## De onde vêm os dados

```
Syscol ── webhook "Pedido de Venda" ──▶ Edge Function syscol-webhook ──▶ syscol.webhook_eventos ──(gatilho)──▶ syscol.pedidos
Syscol ── API (a cada 10 min) ◀────── Edge Function syscol-sync ──▶ syscol.api_linhas ──▶ syscol_aplicar_api()
pg_cron (a cada 2 min) ──▶ Edge Function syscol-avisos ──▶ Web Push (novo 1º lugar, meta do dia batida, loja bateu a meta do dia ou do mês)
```

- O app só lê por `rpc_ranking_vendas`. O schema `syscol` não é acessível pelo navegador.
- Margem, custo e a lista de pedidos só voltam para **gerente** e **admin**.
- Dados de cliente dos pedidos ficam guardados (para o futuro planejamento de entregas), mas nenhuma tela os mostra.

## Regras

| Regra | Como funciona |
|---|---|
| Período | Data de emissão do pedido, no horário de Brasília |
| Cancelados | Fora de todos os totais (status 2 da API ou data de cancelamento) |
| Trocas | Pedido com `pedidocomtroca` conta `valortotal − valordevolucao` (nunca negativo): o crédito dos itens devolvidos não vira venda nova. O pedido original continua contando. O custo cai na mesma proporção. Campos: `syscol.pedidos.valor_venda` / `custo_venda` (o `total` guarda o valor do Syscol) |
| Venda dividida | Pedido com vendedor secundário é repartido pelo percentual de venda de cada um (50/50 se não houver). Decisão da gestão: aqui o ranking difere do relatório do Syscol, que credita o pedido inteiro ao vendedor dos itens |
| Demais pedidos | Pelo vendedor marcado em cada item, como no Syscol |
| Custo / margem | Custo de reposição dos itens não cancelados |
| Meta do mês | Mapa de meta mensal do Syscol; a meta em **Configurar** só vale se o Syscol não tiver meta no mês |
| Meta do dia | Automática: `syscol.meta_do_dia` = (meta do mês − vendido até ontem) ÷ dias de venda que faltam (lista `diasvenda` do Syscol), dividida igualmente entre os usuários com papel **vendedor** ligados ao Syscol. Administradores e gerentes ficam de fora. Meta própria em **Configurar** vale por cima; a meta diária manual só vale em mês sem meta |

## Configuração (já feita no projeto Avanzzi agendamentos)

1. Migrações 07 e 08.
2. Funções `syscol-webhook`, `syscol-sync` e `syscol-avisos`, todas com **Verify JWT desligado**.
3. **Edge Functions → Secrets:** `SYSCOL_API_KEY` (Syscol → Opções → WebHook/API → API de Integração). As chaves VAPID são as mesmas dos lembretes.
4. `supabase/agendar_syscol.sql` (tokens e agendamentos). O banco guarda só o hash dos tokens.
5. No Syscol, aba **WebHook**, operação **Pedido de Venda**: a URL da função `syscol-webhook` com `?token=` no final.

## Conta da TV

Crie em **Usuários** um usuário com o papel **TV (só ranking)**, faça login com ele no navegador da TV e use **Tela cheia**. Essa conta não vê agenda, clientes nem margem, e não recebe notificações.

## Ligar usuários aos vendedores do Syscol

Em **Ranking → Configurar** (admin), escolha o usuário do app de cada vendedor do Syscol. A foto do ranking vem do perfil desse usuário, e o vendedor some do ranking se for desmarcado em **No ranking**.

## Conferir

```sql
-- Últimas sincronizações com a API
select iniciado_em, finalizado_em, resumo, erro from syscol.api_sync_log order by id desc limit 5;

-- Últimos eventos do webhook
select id, recebido_em, payload->>'pedido_numero' as pedido, erro_processamento
from syscol.webhook_eventos order by id desc limit 10;

-- Avisos enviados
select chave, tipo, dados, criado_em from syscol.avisos_enviados order by criado_em desc limit 10;
```

## Entregas (semana de entregas)

Tela **Entregas** (`/entregas`): vendedor vê só os pedidos dele; Logística, gerente e administrador veem todos (com filtro por vendedor).

- **Data da entrega:** data da minuta; sem minuta, a data prometida do pedido (`promessa_data1`), marcada como "Sem minuta · data prometida".
- **Atrasadas:** todas as entregas de semanas anteriores ainda não concluídas, numa seção vermelha no topo.
- **Selo do pedido:** verde = pronto/entregue; azul = aguarda fabricante, mas o depósito tem saldo livre para tudo (dá para adiantar); amarelo = aguardando fabricante; vermelho = risco de atraso (previsão do fabricante depois da entrega ou sem previsão).
- **Estoque do item:** "Em estoque" / "Na carga" / "Entregue"; "Tem no estoque (N livre)" = saldo do depósito menos reservado (o saldo livre é por produto e compartilhado entre pedidos); "Sem estoque · fábrica dd/mm" ou "sem pedido de compra".
- Situação dos itens (`pedidos_itens.entrega`) inferida: 1 disponível, 2 aguardando fabricar, 7 brinde, 16 em carga. **Confirmar com a Fábrica de Sistemas.**
- Tabelas da API usadas: minuta, cargas, estoque_posicao, pedidocompra, pedidocompra_itens, clientes (sincronizadas pelo `syscol-sync`).

## Avisos da loja

- **Meta do dia da loja** e **meta do mês da loja**: pop-up com confete nas telas Ranking e TV (a do mês com troféu e fanfarra), uma vez por tela, antes dos avisos de vendedores.
- Meta do dia do vendedor: pop-up e notificação aos 100% e de novo aos 200%, 300%... (quem pula direto para 300% recebe só o de 300%).
- A mesma notícia vai uma única vez por notificação para vendedores, gerentes e administradores (TV e Logística não recebem push; a TV mostra o pop-up).

## Modo corrida

Tela cheia em `/ranking/corrida` (botão **Modo corrida** no Ranking, ou a bandeira no modo TV). O ranking do mês vira uma corrida:

- Abre mostrando a **última ultrapassagem**: a ordem de antes por um instante e, em seguida, a troca animada (ex.: o 2º pulando para 1º), com o selo "Última ultrapassagem · hoje" (ou o dia em que aconteceu). Depois fica **ao vivo**, atualizando a cada minuto. A última ultrapassagem é mostrada de novo sozinha a cada 20 minutos.
- O **replay do mês**, dia a dia (cerca de 1,7 s por dia), fica no botão ↺.
- Quando alguém passa alguém, a linha desliza por cima das outras, brilha em verde, quem ficou para trás pisca em vermelho e aparece o letreiro "Ultrapassagem" (ou "Novo líder"), com som. No replay do mês, só a troca de líder tem letreiro e som.
- Setas ▲/▼ mostram quantas posições cada um ganhou ou perdeu desde o fechamento do dia anterior.
- Os valores são os mesmos do Ranking (cada dia do replay é o Ranking acumulado do dia 1 até aquele dia). A conta da TV também abre esta tela; os pop-ups de meta aparecem nela quando está ao vivo.
