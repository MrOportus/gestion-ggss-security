import React from 'react';

interface IncludeDemoToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  className?: string;
}

/**
 * Check "Incluir demo" para vistas administrativas.
 * Desmarcado (por defecto) oculta los registros de la instalación demo y de usuarios demo.
 */
const IncludeDemoToggle: React.FC<IncludeDemoToggleProps> = ({ checked, onChange, className = '' }) => (
  <label
    className={`flex items-center gap-1.5 cursor-pointer hover:text-blue-600 transition-colors select-none text-xs text-slate-600 font-medium whitespace-nowrap ${className}`}
    title="Mostrar los registros de pruebas (Sucursal Condominio demo 1 y usuarios demo)"
  >
    <input
      type="checkbox"
      className="rounded text-blue-600 focus:ring-blue-500 accent-blue-600"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
    />
    Incluir demo
  </label>
);

export default IncludeDemoToggle;
