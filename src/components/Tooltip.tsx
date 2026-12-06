import React, { useId, useState } from 'react';
import { HelpCircle } from 'lucide-react';

interface TooltipProps {
  text: string;
  children: React.ReactNode;
  position?: 'top' | 'bottom';
  align?: 'left' | 'center' | 'right';
  className?: string;
}

export const Tooltip: React.FC<TooltipProps> = ({
  text,
  children,
  position = 'top',
  align = 'center',
  className = '',
}) => {
  const [visible, setVisible] = useState(false);
  const tooltipId = useId();

  const positionClass =
    position === 'bottom' ? 'top-full mt-2' : 'bottom-full mb-2';

  const alignClass =
    align === 'left'
      ? 'left-0'
      : align === 'right'
      ? 'right-0'
      : 'left-1/2 -translate-x-1/2';

  return (
    <span
      className={`relative inline-flex ${className}`}
      onMouseEnter={() => setVisible(true)}
      onMouseLeave={() => setVisible(false)}
      onFocus={() => setVisible(true)}
      onBlur={() => setVisible(false)}
      aria-describedby={visible ? tooltipId : undefined}
    >
      {children}
      <span
        id={tooltipId}
        role="tooltip"
        className={`pointer-events-none absolute z-50 ${positionClass} ${alignClass} w-max max-w-64 px-2.5 py-1.5 rounded border border-slate-700 dark:border-slate-300 bg-slate-900 dark:bg-slate-100 text-slate-50 dark:text-slate-900 text-xs font-normal leading-snug text-left whitespace-normal shadow-xs transition-opacity duration-150 ease-out ${
          visible ? 'opacity-100' : 'opacity-0 invisible'
        }`}
      >
        {text}
      </span>
    </span>
  );
};

interface InfoTooltipProps {
  text: string;
  position?: 'top' | 'bottom';
  align?: 'left' | 'center' | 'right';
}

export const InfoTooltip: React.FC<InfoTooltipProps> = ({
  text,
  position = 'top',
  align = 'left',
}) => {
  return (
    <Tooltip text={text} position={position} align={align}>
      <button
        type="button"
        tabIndex={0}
        aria-label={text}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        className="inline-flex items-center justify-center text-slate-400 hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300 transition-colors duration-150 ease-out focus:outline-none focus:text-blue-600 dark:focus:text-blue-400"
      >
        <HelpCircle className="w-3.5 h-3.5" />
      </button>
    </Tooltip>
  );
};
