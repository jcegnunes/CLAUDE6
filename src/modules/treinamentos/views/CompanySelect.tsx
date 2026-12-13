/** Escolha da empresa do colaborador entre as cadastradas no módulo Treinamentos (Clientes). */
import React, { useEffect, useMemo, useState } from 'react';
import { DielectricStorageService } from '../../../services/syncEngine';
import { currentCompanyId } from '../repository';
import { companyChoices, companyLabel, companyOptionText, matchRegisteredCompany, type RegisteredCompany } from '../companies';
import { inputCls } from './ui';

const OTHER = '__outra__';

/** Empresas cadastradas no módulo Treinamentos (e as antigas sem módulo). */
export function useTrainingCompanies(): RegisteredCompany[] {
  return useMemo(() => companyChoices(DielectricStorageService.getClients(currentCompanyId(), 'treinamentos')), []);
}

export const CompanySelect = React.forwardRef<HTMLSelectElement, {
  value: string;
  onChange: (name: string) => void;
  /** Texto da opção vazia (ex.: "Sem empresa") */
  emptyLabel?: string;
  /** Permite digitar uma empresa que não está no cadastro */
  allowOther?: boolean;
  className?: string;
}>(({ value, onChange, emptyLabel = 'Sem empresa', allowOther = true, className = '' }, ref) => {
  const companies = useTrainingCompanies();
  const registered = value ? matchRegisteredCompany(value, companies) : undefined;
  const [typing, setTyping] = useState(() => !!value && !registered);
  const selectValue = typing ? OTHER : registered ? registered.id : '';
  // reconhecida pelo nome fantasia/outra grafia: o formulário passa a usar o nome do cadastro
  useEffect(() => {
    if (!typing && registered && companyLabel(registered) !== value) onChange(companyLabel(registered));
  }, [typing, registered, value, onChange]);

  return (
    <div className="space-y-1.5">
      <select ref={ref} className={`${inputCls} ${className}`} value={selectValue}
        onChange={e => {
          const id = e.target.value;
          if (id === OTHER) { setTyping(true); if (registered) onChange(''); return; }
          setTyping(false);
          const c = companies.find(x => x.id === id);
          onChange(c ? companyLabel(c) : '');
        }}>
        <option value="">{emptyLabel}</option>
        {companies.map(c => <option key={c.id} value={c.id}>{companyOptionText(c)}</option>)}
        {allowOther && <option value={OTHER}>Outra empresa (não cadastrada)…</option>}
      </select>
      {typing && (
        <input className={inputCls} value={value} autoFocus placeholder="Nome da empresa" onChange={e => onChange(e.target.value)} />
      )}
      {!companies.length && <span className="block text-[10px] text-amber-700">Nenhuma empresa cadastrada em Clientes deste módulo.</span>}
    </div>
  );
});
CompanySelect.displayName = 'CompanySelect';
