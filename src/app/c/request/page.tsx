import { redirect } from "next/navigation";

// The request form now lives on the customer's Home tab. Old links land there.
export default function CustomerRequestPage() {
  redirect("/c");
}
