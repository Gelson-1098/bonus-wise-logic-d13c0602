CREATE OR REPLACE FUNCTION public.guard_bonus_period_decisions()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR public.is_master() THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'aberto' OR NEW.reviewed_at IS NOT NULL OR NEW.reviewed_by IS NOT NULL
       OR NEW.closed_at IS NOT NULL OR NEW.closed_by IS NOT NULL OR NEW.paid_at IS NOT NULL
       OR NEW.reopened_at IS NOT NULL OR NEW.reopened_by IS NOT NULL THEN
      RAISE EXCEPTION 'Apenas o Master pode definir status de decisão do período.';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NOT (
      (NEW.status = 'em_preenchimento' AND OLD.status = 'aberto') OR
      (NEW.status = 'enviado' AND OLD.status IN ('aberto','em_preenchimento','correcao_solicitada'))
    ) THEN
      RAISE EXCEPTION 'Apenas o Master pode aprovar, fechar, reabrir ou pagar o período.';
    END IF;
  END IF;
  IF NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by
     OR NEW.review_note IS DISTINCT FROM OLD.review_note
     OR NEW.closed_at IS DISTINCT FROM OLD.closed_at OR NEW.closed_by IS DISTINCT FROM OLD.closed_by
     OR NEW.paid_at IS DISTINCT FROM OLD.paid_at
     OR NEW.reopened_at IS DISTINCT FROM OLD.reopened_at OR NEW.reopened_by IS DISTINCT FROM OLD.reopened_by
     OR NEW.reopen_reason IS DISTINCT FROM OLD.reopen_reason THEN
    RAISE EXCEPTION 'Apenas o Master pode alterar dados de conferência do período.';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS guard_bonus_period_decisions ON public.bonus_periods;
CREATE TRIGGER guard_bonus_period_decisions BEFORE INSERT OR UPDATE ON public.bonus_periods
FOR EACH ROW EXECUTE FUNCTION public.guard_bonus_period_decisions();

CREATE OR REPLACE FUNCTION public.guard_period_entry_values()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _pos uuid; _base numeric;
BEGIN
  IF auth.uid() IS NULL OR public.is_master() THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT e.position_id, p.base_value INTO _pos, _base
      FROM public.employees e LEFT JOIN public.positions p ON p.id = e.position_id
     WHERE e.id = NEW.employee_id;
    NEW.position_id := _pos;
    NEW.base_value := _base;
    NEW.calculated_value := 0;
    NEW.approved_value := NULL;
    NEW.result_status := 'pendente';
    NEW.calc_snapshot := NULL;
    NEW.calculated_at := NULL;
    NEW.calculated_by := NULL;
    RETURN NEW;
  END IF;
  IF NEW.position_id IS DISTINCT FROM OLD.position_id OR NEW.base_value IS DISTINCT FROM OLD.base_value
     OR NEW.calculated_value IS DISTINCT FROM OLD.calculated_value
     OR NEW.approved_value IS DISTINCT FROM OLD.approved_value
     OR NEW.result_status IS DISTINCT FROM OLD.result_status
     OR NEW.calc_snapshot IS DISTINCT FROM OLD.calc_snapshot
     OR NEW.calculated_at IS DISTINCT FROM OLD.calculated_at
     OR NEW.calculated_by IS DISTINCT FROM OLD.calculated_by
     OR NEW.employee_id IS DISTINCT FROM OLD.employee_id
     OR NEW.period_id IS DISTINCT FROM OLD.period_id THEN
    RAISE EXCEPTION 'Valores de bônus só podem ser alterados pelo cálculo oficial.';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS guard_period_entry_values ON public.employee_period_entries;
CREATE TRIGGER guard_period_entry_values BEFORE INSERT OR UPDATE ON public.employee_period_entries
FOR EACH ROW EXECUTE FUNCTION public.guard_period_entry_values();

DROP POLICY IF EXISTS "criterion results write" ON public.employee_criterion_results;
CREATE POLICY "criterion results master write" ON public.employee_criterion_results
FOR ALL TO authenticated USING (public.is_master()) WITH CHECK (public.is_master());