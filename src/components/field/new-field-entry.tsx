import React from "react";
interface Props {
  onOpenWizard: () => void;
}
export function NewFieldButton({ onOpenWizard }: Props) {
  return (
    <button type="button" className="btn btn-primary" onClick={onOpenWizard}>
      New field
    </button>
  );
}
