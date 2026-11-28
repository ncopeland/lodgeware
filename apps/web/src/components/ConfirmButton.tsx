"use client";

/**
 * Submit button that asks for confirmation first. Used for every destructive
 * portal action (delete, remove, deactivate, void).
 */
export function ConfirmButton({
  message,
  children,
  className = "danger",
  name,
  value,
}: {
  message: string;
  children: React.ReactNode;
  className?: string;
  name?: string;
  value?: string;
}) {
  return (
    <button
      type="submit"
      className={className}
      name={name}
      value={value}
      onClick={(e) => {
        if (!window.confirm(message)) e.preventDefault();
      }}
    >
      {children}
    </button>
  );
}
