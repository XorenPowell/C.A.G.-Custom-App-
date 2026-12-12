"use client";

import { useState } from "react";
import Button from "@/ui/Button";
import SoftAlert from "@/ui/SoftAlert";

/**
 * The Accept button. When the customer already has a customer agreement waiting
 * to be signed under Account, it does not submit; it explains where to sign.
 * Otherwise it submits as before (the name field signs the agreement inline).
 */
export default function AcceptQuoteButton({
  blocked,
  disabled,
  label = "Accept quote",
}: {
  blocked: boolean;
  disabled?: boolean;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type={blocked ? "button" : "submit"}
        variant="primary"
        size="lg"
        className="w-full text-[17px]"
        disabled={disabled}
        onClick={blocked ? () => setOpen(true) : undefined}
      >
        {label}
      </Button>
      <SoftAlert
        open={open}
        title="Sign the customer agreement first"
        message="It's in Account → My agreements and takes a minute. Then come back and accept your quote."
        actionLabel="Open My agreements"
        actionHref="/account/agreements"
        onClose={() => setOpen(false)}
      />
    </>
  );
}
