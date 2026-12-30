import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { analyze } from '../src/analyze.js';
import { markdownReport } from '../src/report.js';
import { callTool } from '../src/tools.js';
import { checkText, decoratorGroup, decoratorText, errorText2, findingText, groupName, lineText, partIntro, ruleName, sentence, stepText, verdict } from '../public/access-words.js';

const roots = [], HERE = new URL('./fixtures/nest/', import.meta.url);
async function project(files, version = '11') {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fathom-access-'));
  roots.push(dir);
  const all = { 'package.json': { dependencies: Object.fromEntries(['@nestjs/core', '@nestjs/common', '@nestjs/passport', '@nestjs/jwt', '@nestjs/websockets', '@nestjs/swagger', '@nestjs/graphql', '@nestjs/throttler', 'passport-jwt', 'passport-anonymous', 'jsonwebtoken', 'class-validator', 'class-transformer', 'typeorm', '@nestjs/typeorm', '@prisma/client', '@nestjs/axios', 'nodemailer', 'stripe', '@aws-sdk/client-s3', '@nestjs/config', '@nestjs/microservices', 'zod', 'nestjs-zod', '@nestjs/schedule'].map((k) => [k, version])) }, ...files };
  for (const [f, v] of Object.entries(all)) { await fs.mkdir(path.dirname(path.join(dir, f)), { recursive: true }); await fs.writeFile(path.join(dir, f), typeof v === 'string' ? v : JSON.stringify(v)); }
  const m = await analyze({ id: 'x', name: 'x', path: 'x', dir });
  assert.equal(m.access?.errors, undefined);
  return m;
}
after(() => Promise.all(roots.map((r) => fs.rm(r, { recursive: true, force: true }))));
const EN = (_, en) => en, AR = (ar) => ar;
const kinds = (m) => m.access.findings.map((f) => f.k).sort();
const route = (m, p) => m.access.routes.find((r) => r.path === p || `${r.method} ${r.path}` === p);
const main = "import { NestFactory } from '@nestjs/core';\nimport { AppModule } from './app';\n(async () => { const app = await NestFactory.create(AppModule); await app.listen(3000); })();\n";
const common = "import { CanActivate, Controller, ExecutionContext, Get, Post, Delete, Injectable, Module, Param, SetMetadata, UseGuards, applyDecorators, UnauthorizedException, Req } from '@nestjs/common';\nimport { APP_GUARD, Reflector } from '@nestjs/core';\nimport { AuthGuard, PassportStrategy } from '@nestjs/passport';\nimport { ExtractJwt, Strategy } from 'passport-jwt';\n";
const jwt = "@Injectable() export class Jwt extends PassportStrategy(Strategy) { constructor() { super({ jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(), secretOrKey: process.env.KEY }); } validate(p) { return p; } }\n";

// answers.json is what this very app answered, running on Nest 11, to nobody, to a user and to an admin.
const nest = async (version) => project(Object.fromEntries(await Promise.all(['auth', 'plain', 'global', 'order'].map(async (f) => [`src/${f}.ts`, await fs.readFile(new URL(`${f}.ts.txt`, HERE), 'utf8')]).concat([[ 'src/main.ts', "import { plain } from './plain';\nimport { globalApp } from './global';\nimport { order } from './order';\nPromise.all([plain(), globalApp(), order()]);\n" ]]))), version);
const live = await nest('11');

test('what we say about each route is what the running app does', async () => {
  const answers = JSON.parse(await fs.readFile(new URL('answers.json', HERE), 'utf8')), routes = live.access.routes.filter((r) => r.kind === 'http');
  assert.deepEqual(routes.map((r) => `${r.method} ${r.path}`).sort(), Object.keys(answers).sort());
  for (const r of routes) {
    const name = `${r.method} ${r.path}`, [nobody, user, admin] = answers[name];
    if (r.state === 'unsure') { assert.equal(name, 'GET /a/decode'); continue; } // it stops nobody who can write a token by hand
    assert.equal(r.state === 'open', nobody < 400, `${name}: said ${r.state}, answered ${nobody}`);
    if (r.state === 'denied') assert.ok(admin >= 400, name);
    // Refused as a user and let in as an admin: then the rule has to be named.
    if (user >= 400 && admin < 400) assert.ok(r.who.some((w) => w.vals.some((v) => /admin|cats\.write/.test(v))), `${name}: no rule named`);
    if (user < 400 && nobody >= 400) assert.ok(!r.who.length || r.who.some((w) => w.vals.includes('user')), `${name}: a rule that does not exist`);
  }
});

test('the usual mistakes are found, each once, with the routes they touch', () => {
  const at = (k) => live.access.findings.filter((f) => f.k === k).map((f) => [f.by || f.guard || '', f.routes.map((i) => live.access.routes[i].path)]);
  assert.deepEqual(at('rule-no-guard'), [['Roles', ['/a/roles-no-guard']]]);
  assert.deepEqual(at('class-ignored'), [['Roles', ['/class-ignored']]]);
  assert.deepEqual(at('order'), [['RolesGuard', ['/o/admin']]]);
  assert.deepEqual(at('no-login'), [['RolesGuard', ['/n/admin']]]);
  assert.deepEqual(at('always'), [['Todo', ['/a/todo']]]);
  assert.deepEqual(at('decode'), [['DecodeOnly', ['/a/decode']]]);
  assert.deepEqual(at('denies').map(([g]) => g).sort(), ['Never', 'RolesGuard']);
  assert.deepEqual(at('optional').map(([g]) => g).sort(), ["AuthGuard(['jwt','anonymous'])", 'OptionalJwt', 'Swallows']);
  assert.deepEqual(at('cert-header'), [['CertGuard', ['/a/cert']]]);
  assert.ok(at('secret').length && at('secret-spare').length);
});

test('global guards miss gateways before Nest 12, and cover them from then on', async () => {
  const ws = (m) => m.access.routes.find((r) => r.kind === 'ws').state;
  assert.equal(ws(live), 'open'); // tried: the socket answered without a login
  assert.ok(kinds(live).includes('global-misses'));
  const next = await nest('12');
  assert.equal(ws(next), 'closed');
  assert.ok(!kinds(next).includes('global-misses'));
});

test('decorators of the project are opened up to what they contain', () => {
  const d = (n) => live.access.decorators.find((x) => x.n === n);
  assert.deepEqual(d('Roles').does.meta.map((x) => [x.key, x.readers.map((r) => r.n)]), [['roles', ['RolesGuard', 'HandlerRoles']]]);
  assert.deepEqual(d('Auth').does.guards, ['StrictJwt', 'RolesGuard']);
  assert.deepEqual(d('CurrentUser').does.gives, ['user']);
  assert.equal(d('Get').pkg, '@nestjs/common');
  assert.deepEqual(route(live, '/a/auth-admin').decorators.find((x) => x.n === 'Auth').into, ['metadata roles', 'UseGuards(StrictJwt, RolesGuard)']);
});

test('certificates: asked for or not, any or ours, from the connection or from a header', async () => {
  const app = (tls, body) => project({ 'src/app.ts': `${common}@Injectable() export class CertGuard implements CanActivate { canActivate(c: ExecutionContext) { const req = c.switchToHttp().getRequest(); ${body} } }\n@UseGuards(CertGuard) @Controller('c') export class C { @Get() x() {} }\n@Module({ controllers: [C] }) export class AppModule {}\n`,
    'src/main.ts': `import { NestFactory } from '@nestjs/core';\nimport { AppModule } from './app';\nimport fs from 'fs';\nasync function start() { const httpsOptions = { ${tls} }; const app = await NestFactory.create(AppModule${tls ? ', { httpsOptions }' : ''}); await app.listen(1); }\nstart();\n` });
  const peer = "const cert = req.socket.getPeerCertificate(); if (!cert || !cert.subject) throw new UnauthorizedException(); return cert.subject.CN === 'device';", keys = "key: fs.readFileSync('k'), cert: fs.readFileSync('c'), ca: fs.readFileSync('a')";
  const none = await app('', peer), good = await app(`${keys}, requestCert: true`, peer), any = await app(`${keys}, requestCert: true, rejectUnauthorized: false`, peer), checked = await app(`${keys}, requestCert: true, rejectUnauthorized: false`, 'return req.client.authorized;');
  for (const m of [none, good, any, checked]) assert.deepEqual([route(m, '/c').state, route(m, '/c').tags], ['closed', ['cert']]);
  assert.deepEqual([kinds(none), kinds(good), kinds(any), kinds(checked)], [['cert-not-asked'], [], ['cert-any', 'tls-lax'], ['tls-lax']]);
  assert.deepEqual(good.access.setup[0].tls, { cert: true, ca: true, ask: true, refuse: true });
});

test('a guard that asks a service, options in one object, and a helper that throws', async () => {
  const m = await project({ 'src/main.ts': main, 'src/keys.ts': "export enum Meta { Auth = 'auth_route' }\nexport enum Permission { Read = 'asset.read' }\n",
    'src/auth.service.ts': "import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';\n@Injectable() export class AuthService { constructor(private repo: any) {}\n async authenticate({ headers, query, meta }) { const dto = await this.validate(headers, query); if (!dto.user.isAdmin && meta.admin) throw new ForbiddenException(); return dto; }\n private async validate(headers, query) { const key = headers['x-api-key'] || query.key, bearer = this.bearer(headers); if (key) return this.repo.byKey(key); if (bearer) return this.repo.byToken(bearer); throw new UnauthorizedException(); }\n private bearer(headers) { const [type, token] = (headers.authorization || '').split(' '); return type.toLowerCase() === 'bearer' ? token : null; } }\n",
    'src/app.ts': `${common}import { AuthService } from './auth.service';\nimport { Meta, Permission } from './keys';\nconst read = (r: Reflector, on) => { const o = r.getAllAndOverride(Meta.Auth, on); return o && { admin: false, public: false, ...o }; };\nexport const Authenticated = (o = {}) => { const list = [SetMetadata(Meta.Auth, o)]; if (!o.public) list.push(SetMetadata('docs', true)); return applyDecorators(...list); };\n@Injectable() export class Gate implements CanActivate { constructor(private reflector: Reflector, private auth: AuthService) {}\n async canActivate(c: ExecutionContext) { const o = read(this.reflector, [c.getHandler(), c.getClass()]); if (!o) throw new Error('say who'); if (o.public) return true; const req = c.switchToHttp().getRequest(); req.user = await this.auth.authenticate({ headers: req.headers, query: req.query, meta: { admin: o.admin } }); return true; } }\n@Controller('x') export class X { @Authenticated({ public: true }) @Get('open') a() {} @Authenticated({ permission: Permission.Read, admin: true }) @Get('admin') b() {} @Authenticated() @Get('any') c() {} @Get('forgot') d() {} }\n@Module({ controllers: [X], providers: [AuthService, { provide: APP_GUARD, useClass: Gate }] }) export class AppModule {}\n` });
  assert.deepEqual(m.access.routes.map((r) => [r.path, r.state, r.who.flatMap((w) => w.vals)]), [['/x/open', 'open', []], ['/x/admin', 'closed', ['permission: asset.read', 'admin']], ['/x/any', 'closed', []], ['/x/forgot', 'denied', []]]);
  assert.deepEqual(route(m, '/x/any').tags.sort(), ['key', 'token']);
  assert.equal(route(m, '/x/open').marked.by, 'Authenticated');
});

test('what cannot be known is never called protected', async () => {
  const m = await project({ 'src/main.ts': main, 'src/app.ts': `${common}import { list, Lock } from 'some-package';\n@Injectable() export class Maybe implements CanActivate { constructor(private r: Reflector) {} canActivate(c: ExecutionContext) { if (list.includes(c.getClass())) return true; if (!c.switchToHttp().getRequest().headers.authorization) throw new UnauthorizedException(); return true; } }\n@Injectable() export class Switch implements CanActivate { canActivate() { if (!process.env.ON) throw new UnauthorizedException(); return true; } }\n@Controller('m') export class M { @UseGuards(Maybe) @Get('maybe') a() {} @UseGuards(Lock) @Get('pkg') b() {} @UseGuards(Switch) @Get('switch') c() {} }\n@Module({ controllers: [M] }) export class AppModule {}\n` });
  assert.deepEqual(m.access.routes.map((r) => [r.path, r.state, r.tags]), [['/m/maybe', 'unsure', ['token']], ['/m/pkg', 'unsure', []], ['/m/switch', 'open', ['setting']]]);
});

test('what one walk leaves on a service does not change the next', async () => {
  const m = await project({ 'src/main.ts': main, 'src/app.ts': `${common}@Injectable() export class Plan { private paid: boolean | undefined; constructor(private api: any) {} ok() { if (this.paid !== undefined) return this.paid; this.paid = false; if (this.api.asked()) this.paid = true; return this.paid; } }\n@Injectable() export class Paid implements CanActivate { constructor(private plan: Plan) {} canActivate() { if (!this.plan.ok()) throw new UnauthorizedException(); return true; } }\n@UseGuards(Paid) @Controller('p') export class C { @Get('a') a() {} @Get('b') b() {} @Post('login') c() {} }\n@Module({ controllers: [C], providers: [Plan] }) export class AppModule {}\n` });
  assert.deepEqual(m.access.routes.map((r) => [r.path, r.state, r.tags]), [['/p/a', 'open', ['setting']], ['/p/b', 'open', ['setting']], ['/p/login', 'open', ['setting']]]);
});

test('an id nobody compares with the caller, a lock only the docs show, and an open write', async () => {
  const m = await project({ 'src/main.ts': main, 'src/app.ts': `${common}import { ApiBearerAuth, ApiOperation } from '@nestjs/swagger';\n${jwt}@Controller('n') export class N { @UseGuards(AuthGuard('jwt')) @Get(':id') one(@Param('id') id: string) {} @UseGuards(AuthGuard('jwt')) @Get('mine/:id') mine(@Param('id') id: string, @Req() req) {} @ApiBearerAuth() @ApiOperation({ summary: 'List them' }) @Get() all() {} @Post() add() {} @Post('login') login() {} }\n@Controller('lost') export class Lost { @Get() x() {} }\n@Module({ controllers: [N], providers: [Jwt] }) export class AppModule {}\n` });
  assert.deepEqual(m.access.findings.map((f) => [f.k, f.routes.map((i) => m.access.routes[i].path).join()]).sort(), [['any-id', '/n/:id'], ['docs-only', '/n'], ['not-registered', ''], ['open-write', '/n']]);
  assert.equal(route(m, 'GET /n').summary, 'List them');
});

test('GraphQL goes through the middleware of /graphql', async () => {
  const m = await project({ 'src/main.ts': main, 'src/app.ts': `${common}import { Args, GqlExecutionContext, Mutation, Query, Resolver } from '@nestjs/graphql';\n${jwt}export class GqlAuth extends AuthGuard('jwt') { getRequest(c: ExecutionContext) { return GqlExecutionContext.create(c).getContext().req; } }\n@Injectable() export class Admin implements CanActivate { canActivate(c: ExecutionContext) { return GqlExecutionContext.create(c).getContext().req.user.isAdmin; } }\nexport class SetUser { use(req, res, next) { if (req.headers.authorization) req.user = { isAdmin: false }; next(); } }\n@Resolver() export class R { @Query(() => String) hello() {} @UseGuards(GqlAuth) @Query(() => String, { name: 'myself' }) me() {} @UseGuards(Admin) @Mutation(() => String) wipe() {} }\n@Module({ providers: [R, Jwt] }) export class AppModule { configure(c) { c.apply(SetUser).forRoutes('graphql'); } }\n` });
  assert.deepEqual(m.access.routes.map((r) => [r.method, r.path, r.state, r.who.map((w) => w.path)]), [['QUERY', 'hello', 'open', []], ['QUERY', 'myself', 'closed', []], ['MUTATION', 'wipe', 'closed', ['user.isAdmin']]]);
  assert.deepEqual(kinds(m), []); // the middleware sets the user before the guard asks for it
});

// io-answers.json was recorded the same way: what this app sent back, good answers first, then refusals.
const io = await project({ 'src/io.ts': await fs.readFile(new URL('io.ts.txt', HERE), 'utf8'), 'src/main.ts': "import { io } from './io';\nio();\n" });
test('the fields, numbers, messages and cookies we name are the ones that really leave', async () => {
  const answers = JSON.parse(await fs.readFile(new URL('io-answers.json', HERE), 'utf8'));
  assert.deepEqual(io.access.routes.map((r) => `${r.method} ${r.path}`).sort(), Object.keys(answers).sort());
  for (const { id } of io.access.routes) {
    const r = io.route(id), name = `${r.method} ${r.path}`, [good, ...bad] = answers[name], real = r.out.real || r.out.type, wrap = r.out.wraps?.[0], all = r.shapes[real.ref]?.fields || [], say = wrap ? wrap.fields.map((f) => f.n) : all.map((f) => f.n).filter((n) => !r.gone[real.ref].includes(n));
    assert.equal(r.out.status, good.status, name);
    if (!r.out.manual) { assert.deepEqual(good.keys.filter((k) => !say.includes(k)), [], `${name}: left without being named`); assert.deepEqual(say.filter((k) => !good.keys.includes(k) && !all.find((f) => f.n === k)?.opt), [], `${name}: named but did not leave`); }
    for (const b of bad) assert.ok(r.out.errors.some((e) => e.status === b.status && (e.auto || !e.msg || e.msg === b.msg)), `${name}: ${b.status} ${b.msg} was not foretold`);
    assert.equal(r.out.cookies.length > 0, Boolean(good.cookie), name);
  }
});

test('data problems: a secret behind a narrower type, @Exclude nobody applies, rules nobody runs', () => {
  const at = (k) => io.access.findings.filter((f) => f.k === k).map((f) => [f.tone, f.name || '', f.field || f.fields?.join() || f.no?.join() || '', f.routes.map((i) => io.access.routes[i].path).join()]);
  assert.deepEqual(at('leak').sort(), [['bad', 'Account', 'password', '/io/raw/:id'], ['bad', 'User', 'password', '/io/entity/:id']]);
  assert.match(io.access.findings.find((f) => f.name === 'Account').typed, /Pick<Account/);
  assert.deepEqual(at('rules-idle'), [['bad', 'LoginDto', '', '/idle']]);
  assert.deepEqual(at('cookie-open'), [['wait', 'session', 'secure', '/io/login']]);
  assert.deepEqual(at('open-redirect').map((x) => x[3]), ['/io/go']);
  assert.deepEqual(at('field-dropped')[0].slice(1, 3), ['CreateUserDto', 'role']);
});

test('fields that come in: inherited, picked, optional, nested, with their rules', () => {
  const r = io.route(io.access.routes.find((x) => x.method === 'PATCH').id), f = Object.fromEntries(r.shapes[r.in.body.t.ref].fields.map((x) => [x.n, x]));
  assert.deepEqual(Object.keys(f), ['email', 'age', 'plan', 'address', 'role', 'nick']);
  assert.ok(f.email.opt); // PartialType
  assert.deepEqual([f.age.rules.map((x) => [x.n, ...x.a]), f.plan.t.vals, f.age.doc], [[['Min', 18], ['IsInt']], ['free', 'pro'], 'How old they are']);
  assert.deepEqual(r.shapes[f.address.t.ref].fields.map((x) => x.n), ['city', 'street']);
  assert.deepEqual([r.in.check.whitelist, r.in.params[0].pipes], [true, ['ParseIntPipe']]);
});

test('what is sent to others: which table, which address, and what of the request goes along', async () => {
  const m = await project({ 'src/main.ts': main, 'prisma/schema.prisma': 'model Customer {\n  id Int @id\n  email String\n  passwordHash String\n  orders Order[]\n}\nmodel Order {\n  id Int @id\n}\n',
    'src/app.ts': `${common}import { Body, Query } from '@nestjs/common';\nimport { Entity, Column, Repository } from 'typeorm';\nimport { InjectRepository } from '@nestjs/typeorm';\nimport { HttpService } from '@nestjs/axios';\nimport { PrismaClient } from '@prisma/client';\nimport { createTransport } from 'nodemailer';\nimport { exec } from 'child_process';\nimport { Cron } from '@nestjs/schedule';\nimport { createZodDto } from 'nestjs-zod';\nimport { z } from 'zod';
@Entity() export class Note { @Column() id: number; @Column() text: string; @Column({ select: false }) secret: string; }
export class Prisma2 extends PrismaClient {}
export abstract class Mailer { abstract send(to: string): void; }
@Injectable() export class SmtpMailer extends Mailer { private box = createTransport({}); send(to: string) { this.box.sendMail({ to, subject: 'hi' }); } }
export class NewNote extends createZodDto(z.object({ text: z.string().min(2).max(50), tag: z.enum(['a', 'b']).optional() })) {}
@Injectable() export class Notes { constructor(@InjectRepository(Note) private repo: Repository<Note>, private http: HttpService, private db: Prisma2, private mail: Mailer) {}
  all() { return this.repo.find(); } add(d: NewNote) { this.http.post(\`\${process.env.HOOKS}/notes\`, { text: d.text }); return this.repo.save(d); } raw(q: string) { return this.repo.query(\`select * from note where text = '\${q}'\`); }
  fetchIt(url: string) { return this.http.get(url); } customers() { return this.db.customer.findMany({ select: { id: true, email: true } }); } customer(id: number) { return this.db.customer.findUnique({ where: { id } }); } hello(to: string) { this.mail.send(to); } }
@UseGuards(AuthGuard('jwt')) @Controller('n') export class C { constructor(private n: Notes) {} @Get() all() { return this.n.all(); } @Post() add(@Body() d: NewNote) { return this.n.add(d); } @Get('raw') raw(@Query('q') q: string) { return this.n.raw(q); } @Get('fetch') f(@Query('url') u: string) { return this.n.fetchIt(u); } @Get('people') p() { return this.n.customers(); } @Get('people/:id') one(@Param('id') id: number) { return this.n.customer(id); } @Post('hello') h(@Body('to') to: string) { this.n.hello(to); } @Post('run') r(@Body('cmd') c: string) { exec(c); } }
@Injectable() export class Clock { constructor(private n: Notes) {} @Cron('0 3 * * *') nightly() { this.n.all(); } }
${jwt}@Module({ controllers: [C], providers: [Notes, Prisma2, Clock, Jwt, { provide: Mailer, useClass: SmtpMailer }] }) export class AppModule {}\n` });
  const to = (p) => m.access.routes.find((r) => `${r.method} ${r.path}` === p).out.to.map((x) => [x.kind, x.n.split('.').at(-1), x.what || x.to || '', x.takes || []]), back = (p) => { const r = m.route(m.access.routes.find((x) => `${x.method} ${x.path}` === p).id), t = r.out.real || r.out.type; return r.shapes[t.ref].fields.map((f) => f.n).filter((n) => !r.gone[t.ref].includes(n)); };
  assert.deepEqual(to('POST /n'), [['http', 'post', '{HOOKS}/notes', ['body.text']], ['db', 'save', 'Note', ['body']]]);
  assert.deepEqual(to('POST /n/hello'), [['mail', 'sendMail', '', ['body.to']]]); // through the class the module put in place of the abstract one
  assert.deepEqual([back('GET /n'), back('GET /n/people'), back('GET /n/people/:id')], [['id', 'text'], ['id', 'email'], ['id', 'email', 'passwordHash']]);
  const risks = m.access.findings.filter((f) => /^(sql|ssrf|command|leak)$/.test(f.k)).map((f) => [f.k, f.field || f.takes.join()]);
  assert.deepEqual(risks.sort(), [['command', 'body.cmd'], ['leak', 'passwordHash'], ['sql', 'query.q'], ['ssrf', 'query.url']]);
  const dto = m.route(m.access.routes.find((r) => r.method === 'POST' && r.path === '/n').id);
  assert.deepEqual(dto.shapes[dto.in.body.t.ref].fields.map((f) => [f.n, Boolean(f.opt), (f.rules || []).map((r) => r.n + r.a), f.t.vals]), [['text', false, ['min2', 'max50'], undefined], ['tag', true, [], ['a', 'b']]]);
  assert.deepEqual(m.incoming().jobs.map((j) => [j.name, j.when, j.out[0].what]), [['Clock.nightly', '0 3 * * *', 'Note']]);
  assert.deepEqual(m.outgoing().answers[0].leaks, ['passwordHash']);
});

test('outside services: who they are, where the address comes from, which keys, what they get and from where', async () => {
  const m = await project({ 'src/main.ts': main, '.env': 'SMS_URL=https://real-secret-host.sa\nPAY_KEY=sk_live_real\n', '.env.example': "SMS_URL='https://el.cloud.unifonic.com'\nPAY_KEY=change-me-please\nBOX_HOST=https://api.example.com\n", 'docker-compose.yml': 'services:\n  api:\n    environment:\n      BROKER_URL: amqp://user:hunter2@rabbit:5672\n',
    'src/config.ts': "import { registerAs } from '@nestjs/config';\nexport default registerAs('sms', () => ({ url: process.env.SMS_URL, appSid: process.env.SMS_APP_TOKEN }));\n",
    'src/net.ts': "import { Injectable } from '@nestjs/common';\n@Injectable() export class Net { async go(url, init) { return fetch(url, init); } }\n",
    'src/rates.ts': "import { Injectable } from '@nestjs/common';\nimport { Net } from './net';\n@Injectable() export class Rates { private baseUrl: string; constructor(private net: Net) {}\n onModuleInit() { this.baseUrl = 'https://api.rates.io/v2'; }\n latest() {\n  return this.net.go(`${this.baseUrl}/latest`, { method: 'GET' });\n } }\n",
    'src/app.ts': `${common}import { Body, Inject } from '@nestjs/common';\nimport { ConfigModule, ConfigService } from '@nestjs/config';\nimport { HttpModule, HttpService } from '@nestjs/axios';\nimport { ClientsModule, ClientProxy, Transport } from '@nestjs/microservices';\nimport { Cron } from '@nestjs/schedule';\nimport Stripe from 'stripe';\nimport { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';\nimport sms from './config';\nimport { Net } from './net';\nimport { Rates } from './rates';
@Injectable() export class Out { private s3 = new S3Client({ region: 'me', credentials: { accessKeyId: process.env.S3_KEY, secretAccessKey: process.env.S3_SECRET } });
  constructor(@Inject('PAY') private pay: Stripe, private config: ConfigService, private http: HttpService, @Inject('ORDERS') private orders: ClientProxy, private rates: Rates) {}
  charge(email: string) { return this.pay.customers.create({ email }); }
  text(phone: string, body: string) { return fetch(\`\${this.config.get('sms.url')}/rest/SMS/messages\`, { method: 'POST', headers: { Authorization: this.config.get('sms.appSid') }, body: JSON.stringify({ phone, body }) }); }
  crm(name: string) { return this.http.post('/people', { name }); }
  keep(file) { return this.s3.send(new PutObjectCommand({ Bucket: 'b', Key: file.name, Body: file.data })); }
  tell(id: string) { return this.orders.emit('made', { id }); }
  old() { return fetch('http://legacy.partner.net/feed', { headers: { 'x-api-key': 'abcdef1234567890' } }); }
  face(token: string) { const u = new URL('https://graph.facebook.com/me'); u.searchParams.set('access_token', token); return fetch(u.toString()); }
  hook(url: string) { return fetch(url); } box() { return fetch(process.env.BOX_HOST + '/x'); } mine() { return fetch('http://localhost:9000/x'); }
  @Cron('0 * * * *') hourly() { return this.rates.latest(); } }
@Controller('o') export class C { constructor(private out: Out) {} @Post('login') a(@Body('email') e: string) { return this.out.charge(e); } @Post('verify') b(@Body('phone') p: string) { return this.out.text(p, 'code'); } @Post('token') c(@Body('name') n: string) { return this.out.crm(n); } @Post('reset') d(@Body('url') u: string) { return this.out.hook(u); } }
@Module({ imports: [ConfigModule.forRoot({ load: [sms] }), HttpModule.register({ baseURL: 'https://api.hubapi.com/crm/v3' }), ClientsModule.register([{ name: 'ORDERS', transport: Transport.TCP, options: { host: 'orders', port: 3001 } }])], controllers: [C], providers: [Net, Rates, Out, { provide: 'PAY', useFactory: () => new Stripe(process.env.PAY_KEY) }] }) export class AppModule {}\n` });
  const { list, routes } = m.services(), of = (n) => list.find((s) => s.name === n), brief = (n) => { const s = of(n); return s && [s.zone, s.hosts, s.creds.sort(), s.routes.map((k) => routes[k].path)]; };
  assert.deepEqual(brief('Stripe'), ['outside', [], ['PAY_KEY'], ['/o/login']]);
  assert.deepEqual(brief('Unifonic'), ['outside', ['el.cloud.unifonic.com'], ['SMS_APP_TOKEN'], ['/o/verify']]); // config.get → registerAs → .env.example
  assert.deepEqual([of('Unifonic').envs, of('Unifonic').marks.personal], [['SMS_URL'], ['phone']]);
  assert.deepEqual(brief('HubSpot'), ['outside', ['api.hubapi.com'], [], ['/o/token']]);
  assert.equal(of('HubSpot').calls[0].to, 'https://api.hubapi.com/crm/v3/people');
  assert.deepEqual(brief('Amazon S3'), ['outside', [], ['S3_KEY', 'S3_SECRET'], []]);
  assert.deepEqual([of('Amazon S3').calls[0].what, of('ORDERS').zone, of('Meta (Facebook, WhatsApp)').hosts], ['PutObject', 'mine', ['graph.facebook.com']]);
  assert.deepEqual([of('api.rates.io').jobs, of('api.rates.io').calls[0].from.p, of('api.rates.io').calls[0].p], [['Out.hourly'], 'src/rates.ts', 'src/net.ts']); // who asked, and who carried it
  assert.deepEqual(list.find((s) => s.zone === 'caller').routes.map((k) => routes[k].path), ['/o/reset']);
  assert.equal(of('localhost').zone, 'mine');
  assert.equal(of('BOX_HOST')?.zone, 'unnamed'); // example.com in the sample is a placeholder, not a service
  assert.deepEqual(m.access.findings.filter((f) => /^(plain-http|service-key)$/.test(f.k)).map((f) => [f.k, f.name]).sort(), [['plain-http', 'legacy.partner.net'], ['service-key', 'legacy.partner.net']]);
  assert.doesNotMatch(JSON.stringify([m.services(), m.gates(), m.outgoing()]), /real-secret-host|sk_live|hunter2|abcdef123/); // the real .env stays shut, and no key is repeated
  assert.match(await callTool(m, 'services', { name: 'unifonic' }), /address in SMS_URL[\s\S]*keys: SMS_APP_TOKEN[\s\S]*Sent: phone, body/);
  assert.match(markdownReport(m, 'en'), /### Outside services[\s\S]*\*\*Stripe\*\*/);
});

test('a guard is told step by step, with its conditions and what it answers', () => {
  const g = live.part(live.access.steps.find((s) => s.n === 'OptionsGuard').id), said = g.story[0].lines.map((x) => { const t = lineText(x, 'guard', EN); return `${t.why ? `${t.why}: ` : ''}${t.text}`; });
  assert.deepEqual(said, ['Asks what the route says under “options” (the method only)', 'Reads the authorization header', 'If !t: Refuses: 401 UnauthorizedException', 'Verifies with JwtService.verifyAsync, which throws when it is wrong', 'Puts user on the request for whoever comes next', 'If o.role && req.user.role !== o.role: Refuses: 403 ForbiddenException', 'Lets the request by']);
  assert.deepEqual([g.bare.status, g.routes.map((r) => r.act), g.marks.map((d) => d.n)], [401, ['checks', 'skipped', 'checks'], ['A.Options']]);
  assert.deepEqual(g.findings, []); // other guards in the same file have problems; this one does not
  const d = live.decorator(live.access.decorators.find((x) => x.n === 'Roles').id);
  assert.equal(d.ways.reduce((n, w) => n + w.n, 0), d.count);
  assert.ok(d.ways.some((w) => w.x === '@Roles(Role.Admin)' && w.n > 3));
  assert.deepEqual(d.parts.map((p) => p.n).sort(), ['HandlerRoles', 'RolesGuard']);
});

test('everything has words in both languages, for the page, the report and the assistant', async () => {
  const a = live.access;
  for (const L of [EN, AR]) {
    for (const r of a.routes) { assert.ok(verdict(r, L).text && sentence(r, L)); for (const s of r.steps) for (const x of stepText(s, L)) assert.doesNotMatch(x, /undefined|\[object|NaN/); }
    for (const f of a.findings) { const t = findingText(f, L); assert.ok(t.text, f.k); assert.doesNotMatch(t.title + t.text, /undefined/); }
    for (const d of a.decorators) assert.doesNotMatch(decoratorText(d, L).join(' '), /undefined/);
  }
  for (const L of [EN, AR]) for (const m of [live, io]) {
    for (const f of m.access.findings) assert.doesNotMatch(Object.values(findingText(f, L)).join(' '), /undefined/, f.k);
    for (const s of m.access.steps) { const g = m.part(s.id); assert.doesNotMatch(partIntro(g, L), /undefined/); for (const t of g.story) for (const x of t.lines) assert.doesNotMatch(lineText(x, g.kind, L).text, /undefined|\[object/); }
    for (const d of m.access.decorators) assert.ok(groupName(decoratorGroup(d), L), d.n);
    for (const r of m.access.routes) { assert.ok(checkText(r.in.check, L).text); for (const e of r.out.errors) assert.doesNotMatch(errorText2(e, L).text, /undefined/); }
    for (const s of m.access.shapes.list) for (const f of s.fields) for (const r of f.rules || []) assert.doesNotMatch(ruleName(r, L), /undefined|\[object/);
  }
  assert.match(await callTool(io, 'who_can_reach', { route: 'GET /io/raw/:id' }), /the code really returns Account[\s\S]*password: string \[secret\]\n[\s\S]*404 No such user/);
  assert.match(await callTool(live, 'guard', { name: 'OptionsGuard' }), /1\. Asks what[\s\S]*An empty request is stopped at src\/auth\.ts/);
  assert.match(await callTool(io, 'data_flow', { direction: 'out' }), /Account — SECRET LEAVES: password/);
  assert.match(await callTool(io, 'data_flow', { direction: 'in' }), /LoginDto \(body, UNCHECKED\)/);
  assert.match(markdownReport(live, 'en'), /## Who gets in[\s\S]*`GET \/a\/auth-admin` \| admin \| Needs a token, and lets in only @Auth: admin\./);
  assert.match(await callTool(live, 'who_can_reach', { route: 'GET /a/auth-admin' }), /protected \[token, user\] @Auth: admin[\s\S]*StrictJwt[\s\S]*RolesGuard[\s\S]*Takes from @Auth on the route: admin/);
  assert.match(await callTool(live, 'routes', { state: 'open' }), /GET \/a\/open — open/);
  assert.match(await callTool(live, 'access_problems'), /serious/);
  assert.match(await callTool(live, 'decorators', { name: 'Roles' }), /@Roles .*read by RolesGuard/);
  await assert.rejects(callTool(live, 'who_can_reach', { route: '/nope' }), { code: 'route-not-found' });
  assert.equal(JSON.stringify(live.gates()).includes("'s'"), false); // a secret in the code is pointed at, never repeated
});

test('a project without Nest has no such section', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fathom-access-'));
  roots.push(dir);
  await fs.writeFile(path.join(dir, 'a.js'), 'export const a = 1;\n');
  const m = await analyze({ id: 'x', name: 'x', path: 'x', dir });
  assert.equal(m.gates(), null);
  assert.equal(m.total.access, undefined);
  await assert.rejects(callTool(m, 'routes'), { code: 'no-nest' });
});
