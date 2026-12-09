// @vitest-environment jsdom
import { router } from "./setup";
import { beforeEach, describe, expect, it } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { LoginScreen, RegisterScreen } from "@/components/driver/screens/auth";
import { SessionProvider } from "@/driver/hooks/session";
import { authService, resetMockStore } from "@/driver/services";

const wrap = (ui: React.ReactNode) => render(<SessionProvider>{ui}</SessionProvider>);

beforeEach(async () => { resetMockStore(); await authService.signOut(); router.replace.mockReset(); });

describe("sign in", () => {
  it("validates fields before calling the service", async () => {
    wrap(<LoginScreen />);
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText(/valid email/i)).toBeInTheDocument();
  });
  it("shows the service error for a wrong password", async () => {
    wrap(<LoginScreen />);
    await userEvent.type(screen.getByLabelText("Email"), "driver@parkfee.dev");
    await userEvent.type(screen.getByLabelText("Password"), "wrong-password");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Email or password is incorrect.");
  });
  it("signs the demo driver in and goes home", async () => {
    wrap(<LoginScreen />);
    await userEvent.click(screen.getByRole("button", { name: /driver@parkfee.dev/ }));
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
  });
});

describe("register", () => {
  it("enforces the password rule", async () => {
    wrap(<RegisterScreen />);
    await userEvent.type(screen.getByLabelText("Full name"), "Asha K");
    await userEvent.type(screen.getByLabelText("Email"), "asha@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "short");
    await userEvent.click(screen.getByRole("button", { name: /Create account/ }));
    expect(await screen.findByText(/at least 10/i)).toBeInTheDocument();
  });
});
