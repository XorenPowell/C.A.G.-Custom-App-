import { redirect } from "next/navigation";
import { getMyProfile } from "@/lib/profile";
import { homeFor } from "@/lib/roles";
import { signOut } from "@/app/actions/auth";

export default async function CustomerHomePage() {
  const profile = await getMyProfile();
  if (!profile) redirect("/login");
  if (profile.role !== "customer") redirect(homeFor(profile.role));

  return (
    <main
      style={{
        minHeight: "100vh",
        background: "#0e0f12",
        color: "#f5f7fa",
        fontSize: "16px",
        padding: "16px",
        boxSizing: "border-box",
        overflowX: "hidden",
      }}
    >
      <h1 style={{ fontSize: "24px", fontWeight: 700, margin: "0 0 4px" }}>Customer</h1>
      <p style={{ color: "#99a1ad", margin: "0 0 16px" }}>
        Signed in as {profile.full_name}
      </p>

      <div
        style={{
          background: "#1b1d21",
          borderRadius: "18px",
          padding: "16px",
          marginBottom: "16px",
        }}
      >
        Your jobs and quotes come next.
      </div>

      <form action={signOut}>
        <button
          type="submit"
          style={{
            display: "block",
            width: "100%",
            height: "48px",
            background: "#ccff00",
            color: "#0e0f12",
            border: "none",
            borderRadius: "12px",
            fontWeight: 600,
            fontSize: "16px",
            cursor: "pointer",
          }}
        >
          Sign out
        </button>
      </form>
    </main>
  );
}
