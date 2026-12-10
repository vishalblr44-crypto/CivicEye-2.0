export default function CivicButton({
  variant = 'primary',
  className = '',
  type = 'button',
  ...props
}) {
  const classes = ['civic-button', `civic-button--${variant}`, className]
    .filter(Boolean)
    .join(' ');

  return <button type={type} className={classes} {...props} />;
}
