<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Vínculos manuais de colaboradores são gravados em `employee_period_entries` por período, após autorização pela loja do período, porque o cadastro mestre não deve ser alterado.
- Senhas iniciais e resets usam credenciais temporárias individuais no esquema privado, acessíveis somente por funções administrativas e apagadas após a troca pessoal, para impedir compartilhamento e exposição permanente.
- A exportação financeira de benefícios lê os valores persistidos por funções autenticadas e gera quatro abas no navegador, para preservar o escopo de lojas do usuário sem duplicar dados.
- A evolução de Benefícios mantém cada competência no armazenamento existente, vinculada por `employee_id`, com ocorrências, ajustes e memória de cálculo no próprio registro para preservar históricos sem duplicar o cadastro mestre.
- Benefits mutations use authorized server functions and preserve store-filtered legacy entries before writing per-store settings; shared JSON keys remain protected by Master-only RLS to prevent cross-store disclosure.
- Benefit store comparisons use the shared official identity resolver, and edits must retain their existing entry and competence, to prevent alias mismatches and stale edits creating rows.
- Employee updates are store-scoped at the database boundary (can_access_store): managers add, rename and deactivate employees only in their authorized stores; hard DELETE stays Master-only to preserve history.
- Monthly payment-copy composition uses loaded historical calculation snapshots and period approval in a pure browser-safe helper; ambiguous compositions remain pending to avoid changing official payouts, the bonus engine or screen totals.
- Bonus decision columns (period approval/close/pay, entry values/status/snapshot/position, criterion results) are guarded by DB triggers/RLS for non-Master; the official calculation writes them via the server admin client after RLS-validated reads, to prevent self-approved payouts.
- Internal Benefits store selection resolves exact registered identities before external aliases; employee imports update existing IDs by verified identity without rewriting monthly snapshots, to avoid duplicate people and preserve history.
- Employee deactivation filters open Benefits and Bonus filling and Bonus submission validation, while approved/closed/paid records stay intact; this avoids requiring inactive staff without deleting historical payouts.
- Bonus payment Excel export reuses the WhatsApp copy's official composition (paymentBreakdown) in one sheet; eliminated rows show but never add to totals.
