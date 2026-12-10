import { logoutAction } from "@/app/login/actions";
import { isLoggedIn } from "@/lib/auth";

/** Shown in the header only while logged in. Visitors log in from the Keys page. */
export async function LogoutButton() {
  if (!(await isLoggedIn())) return null;
  return (
    <form action={logoutAction}>
      <button
        type="submit"
        className="inline-flex h-10 items-center rounded-control px-3 text-sm text-muted transition-colors duration-150 hover:bg-subtle hover:text-ink"
      >
        Log out
      </button>
    </form>
  );
}
