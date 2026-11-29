<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Checkbox } from '$lib/components/ui/checkbox';
  import { Label } from '$lib/components/ui/label';
  import * as Alert from '$lib/components/ui/alert';
  import * as Card from '$lib/components/ui/card';
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import QrCodeIcon from '@lucide/svelte/icons/qr-code';
  import ScanPairingCode from './components/ScanPairingCode.svelte';
  import { isTauriMobile } from '../utils/platform.js';
  import { signInWithAliasPassword } from '../utils/alias-sign-in';
  import { Local, Accounts } from '../utils/storage';


  interface Props {
    onSuccess?: (path: string) => void;
  }

  let { onSuccess = () => {} }: Props = $props();

  // Setting up PGP by hand is the worst part of onboarding, and it bites before
  // there is any Settings page to visit, so pairing has to be reachable from
  // the sign-in screen, not only from inside a signed-in session.
  let pairingScannerOpen = $state(false);

  // Client-side login rate limiting to prevent brute-force
  let loginAttempts = 0;
  let loginLockoutUntil = 0;
  const MAX_LOGIN_ATTEMPTS = 5;
  const LOGIN_LOCKOUT_MS = 30_000; // 30 seconds

  // Check if we're in "add account" mode via URL parameter
  const getIsAddingAccount = () =>
    new URLSearchParams(window.location.search).get('add_account') === 'true';
  let isAddingAccount = $state(getIsAddingAccount());

  // Prefill email from ?email= param (even in add-account mode), otherwise from storage
  const getInitialEmail = () => {
    const params = new URLSearchParams(window.location.search);
    const emailParam = params.get('email');
    if (emailParam) return emailParam;
    if (getIsAddingAccount()) return '';
    return Local.get('email') || '';
  };
  const domain = '@turfologyal.com';
  const localPart = (value: string) => value.trim().toLowerCase().endsWith(domain) ? value.trim().slice(0, -domain.length) : value;
  let email = $state(localPart(getInitialEmail()));
  let password = $state('');

  // Guard to prevent multiple event listener attachments
  let loginEffectInitialized = false;
  // Clear email field when navigating to add_account or after sign out
  $effect(() => {
    if (loginEffectInitialized) return;
    loginEffectInitialized = true;

    const clearFields = () => {
      email = '';
      password = '';
    };
    const syncAddAccountState = () => {
      isAddingAccount = getIsAddingAccount();
    };
    const handleLoginClearFields = () => {
      const params = new URLSearchParams(window.location.search);
      const emailParam = params.get('email');
      if (emailParam) {
        email = localPart(emailParam);
        password = '';
      } else {
        clearFields();
      }
      syncAddAccountState();
    };

    const handlePrefillEmail = (e: Event) => {
      email = localPart((e as CustomEvent).detail || '');
      syncAddAccountState();
    };

    // Listen for custom event from navigate function
    window.addEventListener('login-clear-fields', handleLoginClearFields);

    // Listen for prefill event from bootstrap (account switching flow)
    window.addEventListener('login-prefill-email', handlePrefillEmail);

    // Listen for popstate (back/forward navigation)
    const handlePopState = () => {
      // Only act when the user actually lands on the login page (pathname '/').
      // Without this guard, every hash-change popstate inside /mailbox would
      // trigger onSuccess and clobber the URL.
      if (window.location.pathname !== '/') return;

      // If user is authenticated and lands on login via back-navigation,
      // redirect them to the mailbox (defense-in-depth alongside main.ts guard)
      if (!getIsAddingAccount() && hasActiveSession()) {
        onSuccess?.('/mailbox');
        return;
      }

      if (getIsAddingAccount()) {
        const params = new URLSearchParams(window.location.search);
        const emailParam = params.get('email');
        if (!emailParam) {
          clearFields();
        }
      }
      syncAddAccountState();
    };
    window.addEventListener('popstate', handlePopState);

    // Check on mount in case we navigated here with add_account
    if (getIsAddingAccount()) {
      const params = new URLSearchParams(window.location.search);
      if (!params.get('email')) {
        clearFields();
      }
    }
    syncAddAccountState();

    return () => {
      loginEffectInitialized = false;
      window.removeEventListener('login-clear-fields', handleLoginClearFields);
      window.removeEventListener('login-prefill-email', handlePrefillEmail);
      window.removeEventListener('popstate', handlePopState);
    };
  });

  let signMe = $state(Local.get('signMe') === '1');
  let submitRequest = $state(false);
  let submitError = $state('');
  let submitErrorAdditional = $state('');

  const submitButtonText = $derived(submitRequest ? 'Signing in...' : 'Sign In');

  // Check if user has at least one logged-in account with usable credentials.
  // Stale account entries (left over from a previous session whose credentials
  // were cleared) should not count — otherwise the "Try Demo" button is
  // blocked with a confusing "Please sign out" error even though the user
  // has no active session.
  const hasActiveSession = (): boolean => {
    const accounts = Accounts.getAll();
    if (!Array.isArray(accounts) || accounts.length === 0) return false;

    // At least one account must have usable credentials
    const hasCredentials = accounts.some((a) => a.aliasAuth || a.apiKey);
    if (hasCredentials) return true;

    // Also check the shared credential keys (single-account legacy path)
    const aliasAuth = Local.get('alias_auth');
    const authToken = Local.get('authToken');
    return Boolean(aliasAuth || authToken);
  };

  const goToMailbox = () => {
    // Use the SPA callback (which navigates with replace) instead of a hard reload
    onSuccess?.('/mailbox');
  };

  const handleSubmit = async (event?: Event) => {
    event?.preventDefault?.();
    if (submitRequest) return;

    // Rate limiting check
    if (loginLockoutUntil > Date.now()) {
      const remaining = Math.ceil((loginLockoutUntil - Date.now()) / 1000);
      submitError = `Too many login attempts. Please try again in ${remaining} seconds.`;
      return;
    }

    const username = localPart(email || '').trim();
    if (!username || !password) {
      submitError = 'Please enter both email and password.';
      return;
    }

    submitRequest = true;
    submitError = '';
    submitErrorAdditional = '';

    try {
      if (username.includes('@')) throw new Error('Enter your Turfology username only.');
      await signInWithAliasPassword(`${username}${domain}`, password, { staySignedIn: signMe });

      // Clear form fields after successful login
      email = '';
      password = '';

      onSuccess?.('/mailbox');
    } catch (error) {
      loginAttempts++;
      if (loginAttempts >= MAX_LOGIN_ATTEMPTS) {
        loginLockoutUntil = Date.now() + LOGIN_LOCKOUT_MS;
        loginAttempts = 0;
        submitError = `Too many failed attempts. Please try again in ${LOGIN_LOCKOUT_MS / 1000} seconds.`;
      } else {
        if ((error as { status?: number })?.status === 408) {
          submitError =
            'Sign in timed out while loading folders for this mailbox. Please try again.';
        } else {
          submitError = (error as Error)?.message || 'Login failed. Please try again.';
        }
        if ((error as { description?: string })?.description) {
          submitErrorAdditional = (error as { description: string }).description;
        }
      }
    } finally {
      submitRequest = false;
    }
  };
</script>

<div class="flex w-full flex-col items-center gap-3">
  {#if hasActiveSession()}
    <Card.Root class="w-[92%] max-w-[480px] py-0">
      <Card.Content class="flex items-center gap-2 p-3">
        <Button variant="ghost" size="icon" onclick={goToMailbox} aria-label="Back to Mailbox">
          <ChevronLeft class="h-5 w-5" />
        </Button>
        <span class="text-sm font-semibold">
          {isAddingAccount ? 'Back to Mailbox' : 'Return to Mailbox'}
        </span>
      </Card.Content>
    </Card.Root>
  {/if}

  <Card.Root class="w-[92%] max-w-[480px]">
    <Card.Header class="items-center text-center">
      <Card.Title class="w-full text-center text-black dark:text-white"><span class="turfology-wordmark">Turfology</span></Card.Title>
    </Card.Header>

    <Card.Content>
      <form
        onsubmit={(e) => {
          e.preventDefault();
          handleSubmit(e);
        }}
        novalidate
        class="grid gap-4"
      >
        <div class="flex items-center gap-2 rounded-md border border-input bg-background pr-3 focus-within:ring-2 focus-within:ring-ring">
          <Input
            type="text"
            placeholder="Username"
            autocomplete="username"
            autocapitalize="none"
            spellcheck={false}
            aria-label="Turfology username"
            class="min-w-0 flex-1 border-0 bg-transparent shadow-none focus-visible:ring-0"
            bind:value={email}
            required
          />
          <span class="shrink-0 text-sm text-muted-foreground">{domain}</span>
        </div>

        <div class="grid gap-2">
          <Input
            type="password"
            placeholder="Password"
            autocomplete="current-password"
            bind:value={password}
            required
          />
        </div>

        <p class="text-center text-xs text-muted-foreground">
          Use your alias email and generated password to sign in.
        </p>

        <div class="flex items-center gap-2">
          <Checkbox id="stay-signed" bind:checked={signMe} />
          <Label for="stay-signed" class="cursor-pointer text-sm">Stay signed in</Label>
        </div>

        <Button type="submit" class="w-full" disabled={submitRequest}>
          {submitButtonText}
        </Button>

        {#if submitError}
          <Alert.Root variant="destructive">
            <Alert.Description>
              {submitError}
              {#if submitErrorAdditional}
                <p class="mt-1 text-xs opacity-80">{submitErrorAdditional}</p>
              {/if}
            </Alert.Description>
          </Alert.Root>
        {/if}
      </form>

      {#if isTauriMobile}
        <Button
          variant="outline"
          class="mt-4 w-full"
          disabled={submitRequest}
          onclick={() => (pairingScannerOpen = true)}
          data-testid="scan-pairing-btn"
        >
          <QrCodeIcon class="mr-2 h-4 w-4" />
          Scan a setup code
        </Button>
        <p class="mt-2 text-center text-xs text-muted-foreground">
          Use either QR code shown with your alias password, or Sync to another device in Forward
          Email on your computer to also bring PGP keys and settings.
        </p>
      {/if}
    </Card.Content>

  </Card.Root>
</div>

{#if pairingScannerOpen}
  <ScanPairingCode
    onCancel={() => (pairingScannerOpen = false)}
    onDone={() => {
      pairingScannerOpen = false;
      // Same completion as a normal sign-in, which never reloads the page.
      // The reload this used to do froze the app on iOS (tao stopped
      // processing input after a custom-scheme reload) and could race
      // WKWebView's lazy localStorage persistence, losing the just-written
      // credentials and landing back on this screen.
      onSuccess?.('/mailbox');
    }}
  />
{/if}

<style>
  @font-face {
    font-family: "Turfology Ad Lib";
    src: url("/fonts/turf-wordmark.woff2") format("woff2");
    font-weight: 400;
    font-style: normal;
    font-display: swap;
  }
  .turfology-wordmark {
    font-size: min(50pt, 12vw);
    line-height: 1.1;
    display: block;
    width: 100%;
    text-align: center;
    white-space: nowrap;
    font-family: "Turfology Ad Lib", sans-serif;
    font-weight: 400;
    font-style: normal;
    letter-spacing: normal;
  }
</style>
