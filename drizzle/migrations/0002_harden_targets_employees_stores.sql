CREATE OR REPLACE FUNCTION public.guard_store_targets()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE _status period_status; _store uuid; _y int; _m int; _meta numeric;
BEGIN
  IF public.is_master() OR auth.uid() IS NULL THEN RETURN NEW; END IF;
  SELECT status, store_id, year, month INTO _status, _store, _y, _m FROM public.bonus_periods WHERE id = NEW.period_id;
  IF _status IS NULL OR _status NOT IN ('aberto','em_preenchimento','correcao_solicitada') THEN
    RAISE EXCEPTION 'Período não editável para este perfil';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    NEW.period_id := OLD.period_id;
    NEW.target_calculated := OLD.target_calculated;
    NEW.target_adjusted := OLD.target_adjusted;
    NEW.base_history := OLD.base_history;
    NEW.growth_pct := OLD.growth_pct;
  ELSE
    SELECT meta_faturamento INTO _meta FROM public.store_goals
      WHERE store_id = _store AND year = _y AND month = _m ORDER BY version DESC LIMIT 1;
    NEW.target_calculated := _meta;
    NEW.target_adjusted := NULL;
    NEW.base_history := NULL;
    NEW.growth_pct := NULL;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS guard_store_targets ON public.store_targets;
CREATE TRIGGER guard_store_targets BEFORE INSERT OR UPDATE ON public.store_targets
FOR EACH ROW EXECUTE FUNCTION public.guard_store_targets();

CREATE OR REPLACE FUNCTION public.guard_employee_position()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF public.is_master() OR auth.uid() IS NULL THEN RETURN NEW; END IF;
  IF NEW.position_id IS DISTINCT FROM OLD.position_id THEN
    RAISE EXCEPTION 'Somente o Master pode alterar o cargo do colaborador';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS guard_employee_position ON public.employees;
CREATE TRIGGER guard_employee_position BEFORE UPDATE ON public.employees
FOR EACH ROW EXECUTE FUNCTION public.guard_employee_position();

DROP POLICY IF EXISTS "stores read" ON public.stores;
CREATE POLICY "stores read" ON public.stores FOR SELECT TO authenticated
USING (public.can_access_store(id));