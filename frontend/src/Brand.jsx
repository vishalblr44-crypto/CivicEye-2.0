import { Eye } from 'lucide-react';

export default function Brand({ small = false, className = '' }) {
  const classes = ['brand', small && 'brand-small', className].filter(Boolean).join(' ');

  return (
    <span className={classes}>
      <span className="brand-mark" aria-hidden="true">
        <Eye size={small ? 17 : 20} strokeWidth={1.6} />
        <i />
      </span>
      <span className="brand-wordmark">CIVIC<span className="brand-accent">EYE</span></span>
    </span>
  );
}
