export default function CivicPanel({ as: Element = 'div', className = '', ...props }) {
  const classes = ['civic-panel', className].filter(Boolean).join(' ');
  return <Element className={classes} {...props} />;
}
