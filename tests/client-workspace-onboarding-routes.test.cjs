/* eslint-disable @typescript-eslint/no-require-imports */
const test = require('node:test');
const assert = require('node:assert/strict');
const load = require('./helpers/load-typescript.cjs');

const nextServer = {
  NextResponse: {
    json(body, init = {}) { return { body, status: init.status || 200 }; },
  },
};

function setupRoute(overrides = {}) {
  const calls = { provision: [], sessions: [], pendingWrites: [] };
  const auth = {
    getPendingClientSetupSession: async () => ({ userId: 'verified-user-id', email: 'owner@example.test', ...overrides.pending }),
    getPrimaryMembership: async () => (overrides.existing || calls.provision.length ? {
      organizationId: 'org-id', organizationSlug: 'haven-homes', membershipId: 'membership-id', role: 'owner',
      ...overrides.membership,
    } : null),
    setClientSession: async value => calls.sessions.push(value),
    setPendingClientSetupSession: async value => calls.pendingWrites.push(value),
  };
  const route = load('app/api/client-auth/setup-workspace/route.ts', {
    'next/server': nextServer,
    '@/lib/organization-industries': load('lib/organization-industries.ts'),
    '@/lib/supabase/server': { createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'verified-user-id', email: 'owner@example.test', email_confirmed_at: overrides.unverified ? null : '2026-11-18' } } }) } }) },
    '@/lib/client-onboarding': { provisionClientWorkspace: async input => calls.provision.push(input) },
    '@/lib/client-auth': { getClientAccountMode: async () => 'organization', ...auth, ...overrides.auth },
  }, '', { URL });
  return { POST: route.POST, calls };
}

function signupRoute(overrides = {}) {
  const calls = { pendingWrites: [], sessions: [] };
  const route = load('app/api/client-auth/signup/route.ts', {
    '@/lib/platform-admin-access': { establishAccountSession: async () => undefined },
    'next/server': nextServer,
    '@/lib/client-auth': {
      signUpClient: async (...args) => { calls.signupArgs = args; return overrides.auth || { user: { id: 'auth-user-id', email: 'owner@example.test' } }; },
      setPendingClientSetupSession: async value => calls.pendingWrites.push(value),
      getMembershipForOrganization: async () => overrides.membership || null,
      setClientSession: async value => calls.sessions.push(value),
    },
    '@/lib/organization-membership': {
      acceptOrganizationInvitation: async () => ({ organization_id: 'invited-org-id' }),
    },
    '@/lib/resend-events': {
      fluxknightPortalUrl: () => 'https://portal.example.test',
      sendFluxknightLifecycleEvent: async () => undefined,
    },
  });
  return { POST: route.POST, calls };
}

function loginRoute(overrides = {}) {
  const calls = { provision: [], pendingWrites: [], sessions: [], lifecycle: [] };
  const route = load('app/api/client-auth/login/route.ts', {
    '@/lib/auth-navigation': load('lib/auth-navigation.ts',{},'',{URL}),
    '@/lib/platform-admin-access': { isVerifiedPlatformAdmin:async()=>false, establishAccountSession:async()=>undefined },
    '@/lib/admin-auth': { clearAdminSession:async()=>undefined },
    'next/server': nextServer,
    '@/lib/client-onboarding': { provisionClientOrganization: async input => calls.provision.push(input) },
    '@/lib/client-auth': {
      clearClientSession:async()=>undefined,
      clearManagerSession:async()=>undefined,
      getClientAccountMode:async()=>overrides.mode || null,
      setManagerSession:async()=>undefined,
      clearPendingClientSetupSession:async()=>undefined,
      signInClient: async () => overrides.auth || { user: { id: 'auth-user-id', email: 'owner@example.test', user_metadata: {} } },
      getPendingClientSetupSession: async () => overrides.pending || null,
      getPrimaryMembership: async () => overrides.membership || null,
      getMembershipForOrganization: async () => overrides.membership || null,
      setPendingClientSetupSession: async value => calls.pendingWrites.push(value),
      setClientSession: async value => calls.sessions.push(value),
      clientAccountExists: async () => true,
    },
    '@/lib/organization-membership': {
      acceptOrganizationInvitation: async () => {
        if (overrides.invitationError) throw new Error(overrides.invitationError);
        return { organization_id: 'invited-org-id' };
      },
    },
    '@/lib/resend-events': {
      fluxknightPortalUrl: () => 'https://portal.example.test',
      sendFluxknightLifecycleEvent: async value => calls.lifecycle.push(value),
    },
  });
  return { POST: route.POST, calls };
}

const request = body => ({ json: async () => body });

test('workspace setup uses the signed pending user, forwards the selected industry and continues into the wizard', async () => {
  const route = setupRoute({ pending: { txRef: 'payment-ref' } });
  const response = await route.POST(request({
    user_id: 'attacker-controlled-id',
    company_name: 'Haven Homes',
    industry_slug: 'real-estate',
  }));
  assert.equal(response.status, 200);
  assert.equal(route.calls.provision.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(route.calls.provision[0])), {
    userId: 'verified-user-id',
    organizationName: 'Haven Homes',
    organizationSlug: 'haven-homes',
    industrySlug: 'real-estate',
    businessEmail: 'owner@example.test',
    startTrial: false,
  });
  assert.equal(route.calls.sessions[0].userId, 'verified-user-id');
  assert.equal(response.body.redirect_to, '/onboarding?tx_ref=payment-ref');
});

test('workspace setup does not convert a failed invitation into an owner workspace', async () => {
  const route = setupRoute({ pending: { invitationToken: 'invite-token' } });
  const response = await route.POST(request({ company_name: 'Haven Homes', industry_slug: 'real-estate' }));
  assert.equal(response.status, 409);
  assert.equal(route.calls.provision.length, 0);
  assert.equal(route.calls.sessions.length, 0);
});

test('workspace setup rejects malformed industry values before provisioning', async () => {
  const route = setupRoute();
  const response = await route.POST(request({ company_name: 'Haven Homes', industry_slug: '../xposure' }));
  assert.equal(response.status, 400);
  assert.equal(route.calls.provision.length, 0);
});

test('new signup persists onboarding and payment context across email verification', async () => {
  const route = signupRoute();
  const response = await route.POST(request({
    full_name: 'Newton Example',
    email: 'owner@example.test',
    password: 'safe-password',
    password_confirmation: 'safe-password',
    payment_tx_ref: 'paid-checkout-ref',
    post_signup_path: '/portal',
  }));
  assert.equal(response.status, 201);
  assert.equal(response.body.requires_email_confirmation, true);
  assert.equal(route.calls.pendingWrites[0].userId, 'auth-user-id');
  assert.equal(route.calls.pendingWrites[0].nextPath, '/account/choose-mode');
  assert.equal(route.calls.pendingWrites[0].txRef, 'paid-checkout-ref');
});

test('login after email verification restores a pending owner workspace instead of losing checkout context', async () => {
  const route = loginRoute({ mode: 'organization', pending: { userId: 'auth-user-id', email: 'owner@example.test', nextPath: '/portal', txRef: 'old-ref' } });
  const response = await route.POST(request({ email: 'owner@example.test', password: 'safe-password', payment_tx_ref: 'current-ref' }));
  assert.equal(response.status, 200);
  assert.equal(response.body.requires_workspace_setup, true);
  assert.equal(response.body.redirect_to, '/account/setup');
  assert.equal(route.calls.pendingWrites[0].userId, 'auth-user-id');
  assert.equal(route.calls.pendingWrites[0].nextPath, '/onboarding');
  assert.equal(route.calls.pendingWrites[0].txRef, 'current-ref');
  assert.equal(route.calls.provision.length, 0);
});

test('failed invitation login never invokes owner workspace provisioning', async () => {
  const route = loginRoute({
    pending: { userId: 'auth-user-id', email: 'owner@example.test', invitationToken: 'expired-invite' },
    invitationError: 'Invitation expired',
  });
  const response = await route.POST(request({ email: 'owner@example.test', password: 'safe-password' }));
  assert.notEqual(response.status, 200);
  assert.equal(route.calls.provision.length, 0);
  assert.equal(route.calls.sessions.length, 0);
});

 test('verified owner recovers missing setup cookie using live identity', async () => {
  const route = setupRoute({ auth: { getPendingClientSetupSession: async () => null } });
  const response = await route.POST(request({ company_name: 'Haven Homes', industry_slug: 'real-estate', user_id: 'forged' }));
  assert.equal(response.status, 200);
  assert.equal(route.calls.pendingWrites[0].userId, 'verified-user-id');
  assert.equal(route.calls.provision[0].userId, 'verified-user-id');
  assert.equal(response.body.redirect_to, '/portal');
});
 test('missing cookie never provisions manager or unselected accounts', async () => {
  for (const mode of ['manager', null]) {
    const route = setupRoute({ auth: { getPendingClientSetupSession: async () => null, getClientAccountMode: async () => mode } });
    const response = await route.POST(request({ company_name: 'Haven Homes' }));
    assert.equal(response.status, 409);
    assert.equal(route.calls.provision.length, 0);
    assert.equal(route.calls.pendingWrites.length, 0);
  }
});

test('existing owner resumes without reprovisioning or resetting workspace', async () => {
  const route = setupRoute({ existing: true });
  const response = await route.POST(request({company_name:'Haven Homes',industry_slug:'real-estate'}));
  assert.equal(response.status,200);
  assert.equal(route.calls.provision.length,0);
  assert.equal(route.calls.sessions[0].organizationId,'org-id');
  assert.equal(response.body.redirect_to,'/portal');
});
test('existing non-owner cannot provision or establish an owner session', async () => {
  const route = setupRoute({ existing:true,membership:{role:'manager'} });
  const response = await route.POST(request({company_name:'Haven Homes',industry_slug:'real-estate'}));
  assert.equal(response.status,403);
  assert.equal(route.calls.provision.length,0);
  assert.equal(route.calls.sessions.length,0);
});
test('unsupported or missing industry cannot provision', async () => {
  for(const industry_slug of ['', 'unknown-industry']) {
    const route=setupRoute();
    const response=await route.POST(request({company_name:'Haven Homes',industry_slug}));
    assert.equal(response.status,400);
    assert.equal(route.calls.provision.length,0);
  }
});

test('unverified users cannot provision workspaces', async()=>{const r=setupRoute({unverified:true});assert.equal((await r.POST(request({company_name:'Haven Homes',industry_slug:'hotels'}))).status,401);assert.equal(r.calls.provision.length,0);});
test('missing organization name cannot provision',async()=>{const r=setupRoute();assert.equal((await r.POST(request({company_name:'',industry_slug:'hotels'}))).status,400);assert.equal(r.calls.provision.length,0);});
test('each primary industry receives dashboard access with name and industry only',async()=>{for(const industry_slug of ['real-estate','hotels','photography-studio','restaurants','other']){const r=setupRoute();const result=await r.POST(request({company_name:'Haven Homes',industry_slug}));assert.equal(result.status,200);assert.equal(result.body.redirect_to,'/portal');assert.equal(r.calls.provision[0].industrySlug,industry_slug);}});


test('obfuscated repeated signup returns the same neutral response as a new signup', async () => {
  const body={full_name:'Example User',email:'owner@example.test',password:'safe-password',password_confirmation:'safe-password'};
  const fresh=signupRoute();
  const repeated=signupRoute({auth:{user:{id:'opaque-placeholder',email:'owner@example.test',identities:[]}}});
  const a=await fresh.POST(request(body)), b=await repeated.POST(request(body));
  assert.equal(a.status,b.status);
  assert.deepEqual(JSON.parse(JSON.stringify(a.body)),JSON.parse(JSON.stringify(b.body)));
  assert.match(b.body.message,/If email verification is needed/);
  assert.equal(repeated.calls.sessions.length,0);
});

test('resend acceptance does not promise delivery or disclose account status', async () => {
  const route=load('app/api/client-auth/resend-verification/route.ts',{'next/server':nextServer,'@/lib/client-auth':{resendClientVerification:async()=>undefined}},'',{URL});
  const result=await route.POST({url:'https://fluxknight.space/api/client-auth/resend-verification',json:async()=>({email:'owner@example.test'})});
  assert.equal(result.status,200);
  assert.match(result.body.message,/If verification is still needed/);
  assert.doesNotMatch(result.body.message,/email sent/i);
});
