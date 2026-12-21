import styles from './Editor.module.css';

type Props<T extends string | number> = {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  disabled?: boolean;
  onChange: (value: T) => void;
};

/** Elegir una opción entre pocas, todas a la vista. */
export function Segmented<T extends string | number>({
  label,
  value,
  options,
  disabled,
  onChange,
}: Props<T>) {
  return (
    <div className={styles.control}>
      <span className="field-label" aria-hidden="true">
        {label}
      </span>
      <div className={styles.segmented} role="group" aria-label={label}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={option.value === value}
            disabled={disabled}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}
