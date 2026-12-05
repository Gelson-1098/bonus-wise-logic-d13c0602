# Roadmap

## Central de resultados coletivos por loja
- [ ] Reutilizar o período, os critérios e o motor de bônus existentes
- [ ] Lançar e alterar uma vez por loja/mês, replicando a todos os colaboradores ativos vinculados
- [ ] Preservar faltas, atrasos, presenteísmo e demais lançamentos individuais
- [ ] Validar cálculo, persistência, duplicidade, permissões e isolamento entre lojas/períodos

## Base compartilhada de colaboradores
- [ ] Garantir cadastro/desativação Gerente por loja e ocultar inativos do preenchimento aberto de bônus e benefícios, preservando históricos fechados
- [ ] Corrigir identificação de Jabaquara e listas de colaboradores por loja
- [ ] Permitir atualização da base por Excel sem duplicar nem alterar históricos
- [ ] Validar listas autenticadas, importação, persistência e testes
- [x] Confirmado: contas de login permanecem separadas do cadastro de colaboradores

## Publicação solicitada
- [x] Corrigir e validar a composição histórica da cópia de pagamento sem alterar o motor
- [x] Solicitar publicação da cópia corrigida; os dois alertas anteriores de permissões permanecem informados

## Cópia da relação de pagamento mensal
- [x] Adicionar botão e mensagem usando somente dados carregados, sem alterar bonificações
- [x] Validar classificação, totais e cópia na tela autenticada

## Revisão de estabilidade para uso
- [x] Revisar erros, acesso, Benefícios e impedimentos reais
- [x] Corrigir identidade de loja, edição fora do período, valores zero e erros administrativos; reforçar cadastro mestre
- [x] Executar testes e verificar navegação Master e Gerente, salvar/editar/F5/excluir e fechamento; remover registros temporários
- [x] Conferir compilação e revisar alertas aprofundados; auditoria não equivale a garantia de ausência de todos os problemas

## Permissões de Benefícios Mensais
- [x] Corrigir leitura/gravação de registros legados e validar autorização por loja
- [x] Unificar bloqueio somente em competências formalmente fechadas
- [x] Testar persistência e exclusão com Master e Gerente, primeiro acesso, troca de senha, lojas autorizadas e meses fechados; usuários e lançamentos de teste removidos

- [x] Auditar tela, resolução, banco e dados atuais
- [x] Adicionar escopo mensal mínimo e resolução determinística
- [x] Implementar edição em rascunho e salvamento explícito seguro
- [x] Configurar somente regras fornecidas para Spoleto e preservar Aeroporto
- [x] Validar isolamento, ausência de fallback, histórico e motor existente

- [x] Corrigir composição do faturamento para metas: receita líquida + taxa de serviço/entrega; validar com RelatorioConsolidadoVenda_1_1.xls sem alterar outros módulos.
## Login e importação de funcionários
- [x] Simplificar visualmente somente as telas inicial e de acesso
- [x] Importar PDF/Excel e identificar nome, loja e cargo
- [x] Permitir conferência e correção antes de salvar
- [x] Impedir duplicatas e validar persistência após atualização

## Gestão de dados de Metas
- [x] Mapear persistência atual de metas e realizado
- [x] Implementar limpeza Master por ano, mês e loja opcional
- [x] Adicionar confirmação e atualização automática na tela de Metas
- [x] Validar isolamento entre lojas e períodos
## Benefits persistence and WhatsApp copy
- [x] Audit current Benefits server functions, page mutations, and store authorization
- [x] Route Benefits reads/writes through authorized server functions with explicit database error handling
- [x] Add consolidated and individual WhatsApp clipboard actions using existing calculated values
- [x] Validate save, edit, deduplication, reload persistence, clipboard output, and unauthorized store rejection

## Vínculo manual de colaborador ao período
- [x] Auditar período, vínculos existentes, permissões e proteção contra duplicidade
- [x] Implementar busca autenticada de colaboradores disponíveis por período
- [x] Adicionar seleção e vínculo manual no card Colaboradores
- [x] Validar Jabaquara — Julho/2026, atualização imediata e rejeição de duplicidade

## Regras mensais de 2026
- [x] Replicar as regras vigentes para todos os meses de 2026, preservando os escopos Global, Spoleto e Aeroporto
- [x] Vincular somente períodos ainda sem regra e validar que os lançamentos foram desbloqueados

## Credenciais temporárias e exportação Excel
- [x] Implementar credenciais temporárias individuais e descarte após troca
- [x] Atualizar criação, reset, cópia e WhatsApp na Central de Usuários
- [x] Implementar exportação Excel em quatro abas com filtros e autorização
- [x] Validar acesso, reset, permissões, arquivo e compilação

## Evolução incremental de Benefícios
- [x] Auditar persistência, funcionários, permissões e histórico existentes
- [x] Tornar calendário automático e integrar funcionários oficiais por employee_id
- [x] Implementar ocorrências, modalidades de transporte e ajustes com memória histórica
- [x] Implementar zeramento, reativação e desfazer persistente com auditoria
- [x] Aperfeiçoar consolidado, Excel e WhatsApp multiloja
- [x] Validar cálculos, persistência, duplicidade, fechamento e permissões
