import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { analyze } from '../src/analyze.js';
import { readSelector, readTemplate } from '../src/scan/template.js';

const roots = [];
async function project(files) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fathom-wiring-'));
  roots.push(dir);
  for (const [f, v] of Object.entries(files)) { await fs.mkdir(path.dirname(path.join(dir, f)), { recursive: true }); await fs.writeFile(path.join(dir, f), typeof v === 'string' ? v : JSON.stringify(v)); }
  return analyze({ id: 'x', name: 'x', path: 'x', dir });
}
after(() => Promise.all(roots.map((r) => fs.rm(r, { recursive: true, force: true }))));
const dead = (m) => m.clean().files.map((x) => x.p).sort();

const ng = "import { Component, Directive, Pipe, NgModule, Injectable, Input, Output, EventEmitter, input, output, model } from '@angular/core';\n";
const comp = (name, sel, { tpl = '<i></i>', body = '', head = '', meta = '' } = {}) => `${ng}${head}@Component({ selector: '${sel}', template: \`${tpl}\`, standalone: false${meta} })\nexport class ${name} { ${body} }\n`;
const ngApp = { 'package.json': { dependencies: { '@angular/core': '20', '@angular/platform-browser': '20' } }, 'src/main.ts': "import { platformBrowser } from '@angular/platform-browser';\nimport { AppModule } from './app.module';\nplatformBrowser().bootstrapModule(AppModule);\n" };

test('NgModule: a component is used when a template, a route or a dialog shows it, not when a module lists it', async () => {
  const m = await project({ ...ngApp,
    'src/app.module.ts': `${ng}import { AppComponent } from './app.component';\nimport { SharedModule } from './shared/shared.module';\nimport { SpareModule } from './spare/spare.module';\nimport { OldComponent } from './old.component';\nimport { PageComponent } from './page.component';\nimport { DialogComponent } from './dialog.component';\nimport { routes } from './routes';\n@NgModule({ declarations: [AppComponent, OldComponent, PageComponent, DialogComponent], imports: [SharedModule, SpareModule, routes()], bootstrap: [AppComponent] })\nexport class AppModule {}\n`,
    'src/app.component.ts': `${ng}import { DialogComponent } from './dialog.component';\n@Component({ selector: 'app-root', templateUrl: './app.component.html', standalone: false })\nexport class AppComponent { constructor(private dialog: any) {} go() { this.dialog.open(DialogComponent); } }\n`,
    'src/app.component.html': '<app-card [title]="a > b ? 1 : 2" (closed)="go()">{{ when | ago: 1 }}</app-card>\n<p appGlow>x</p>\n',
    'src/routes.ts': "import { PageComponent } from './page.component';\nexport const routes = () => [{ path: '', component: PageComponent }];\n",
    'src/page.component.ts': comp('PageComponent', 'app-page'), 'src/dialog.component.ts': comp('DialogComponent', 'app-dialog'),
    'src/old.component.ts': comp('OldComponent', 'app-old', { tpl: '<app-inner></app-inner>' }), 'src/old.component.spec.ts': "import { OldComponent } from './old.component';\nOldComponent;\n",
    'src/shared/parts.ts': "import { CardComponent } from './card.component';\nimport { AgoPipe } from './ago.pipe';\nimport { GlowDirective } from './glow.directive';\nimport { InnerComponent } from './inner.component';\nexport const PARTS = [CardComponent, AgoPipe, GlowDirective, InnerComponent];\n",
    'src/shared/shared.module.ts': `${ng}import { PARTS } from './parts';\n@NgModule({ declarations: [...PARTS], exports: [...PARTS] })\nexport class SharedModule {}\n`,
    'src/shared/card.component.ts': comp('CardComponent', 'app-card', { body: "@Input() title = ''; @Input() footer = ''; @Output() closed = new EventEmitter(); @Output() opened = new EventEmitter();" }),
    'src/shared/ago.pipe.ts': `${ng}@Pipe({ name: 'ago', standalone: false })\nexport class AgoPipe { transform(v: any) { return v; } }\n`,
    'src/shared/glow.directive.ts': `${ng}@Directive({ selector: '[appGlow]', standalone: false })\nexport class GlowDirective {}\n`,
    'src/shared/inner.component.ts': comp('InnerComponent', 'app-inner'),
    'src/spare/spare.module.ts': `${ng}import { SpareComponent } from './spare.component';\n@NgModule({ declarations: [SpareComponent], exports: [SpareComponent] })\nexport class SpareModule {}\n`,
    'src/spare/spare.component.ts': comp('SpareComponent', 'app-spare'),
  });
  // What only a dead component shows is dead with it.
  assert.deepEqual(dead(m), ['src/old.component.ts', 'src/spare/spare.component.ts']);
  const old = m.clean().files.find((x) => x.p === 'src/old.component.ts');
  assert.deepEqual([old.tail, old.reg.map((r) => r.p), old.tested], [['src/shared/inner.component.ts'], ['src/app.module.ts'], true]);
  assert.deepEqual(m.clean().spare.map((s) => [s.at, s.n, s.kind]), [['AppModule', 'SpareModule', 'declarations']]);
  assert.deepEqual(m.clean().silent.map((s) => `${s.c}.${s.n} ${s.k}`), ['CardComponent.footer in', 'CardComponent.opened out']);
  const card = m.place('f:src/shared/card.component.ts').usedBy.find((u) => u.k === 'template');
  assert.deepEqual([card.p, card.h], ['src/app.component.ts', 'src/app.component.html:1']);
});

test('standalone: an import missing from the template, and an attribute whose directive was never imported', async () => {
  const alone = (name, sel, tpl, imports = '', body = '', head = '') => `${ng}${head}@Component({ selector: '${sel}', template: \`${tpl}\`, imports: [${imports}] })\nexport class ${name} { ${body} }\n`;
  const m = await project({ 'package.json': ngApp['package.json'], 'src/main.ts': "import { bootstrapApplication } from '@angular/platform-browser';\nimport { App } from './app';\nbootstrapApplication(App);\n",
    'src/app.ts': alone('App', 'app-root', '<app-used [(value)]="v" [size]="1" /><div appTip></div>', 'Used, Idle', '', "import { Used } from './used';\nimport { Idle } from './idle';\n"),
    'src/used.ts': alone('Used', 'app-used', '<b></b>', '', "value = model(0); size = input(1); color = input.required<string>(); done = output<void>();"),
    'src/idle.ts': alone('Idle', 'app-idle', ''), 'src/tip.ts': `${ng}@Directive({ selector: '[appTip]' })\nexport class Tip {}\n`,
  });
  assert.deepEqual(m.clean().spare.map((s) => [s.at, s.n, s.kind]), [['App', 'Idle', 'template']]);
  assert.deepEqual(m.knots().unimported.map((x) => [x.c, x.n]), [['App', 'Tip']]);
  assert.deepEqual(m.clean().silent.map((s) => s.n), ['color', 'done']);
  assert.deepEqual(dead(m), ['src/idle.ts', 'src/tip.ts']);
});

test('Nest: registered services nobody injects, needless imports, and copies; what starts by itself is left alone', async () => {
  const nest = "import { Module, Injectable, Controller, Get, UseGuards, OnModuleInit } from '@nestjs/common';\n", inj = (n, body = '', head = '') => `${nest}${head}@Injectable()\nexport class ${n} { ${body} }\n`;
  const mod = (n, meta, head) => `${nest}${head}@Module({ ${meta} })\nexport class ${n} {}\n`;
  const m = await project({ 'package.json': { dependencies: { '@nestjs/core': '11', '@nestjs/common': '11' } }, 'src/main.ts': "import { NestFactory } from '@nestjs/core';\nimport { AppModule } from './app.module';\nNestFactory.create(AppModule);\n",
    'src/app.module.ts': mod('AppModule', 'imports: [UsersModule, MailModule, DbModule, LogModule]', "import { UsersModule } from './users/users.module';\nimport { MailModule } from './mail/mail.module';\nimport { DbModule } from './db/db.module';\nimport { LogModule } from './log/log.module';\n"),
    'src/db/db.module.ts': mod('DbModule', 'providers: [DbService], exports: [DbService]', "import { DbService } from './db.service';\n"), 'src/db/db.service.ts': inj('DbService'),
    'src/log/log.module.ts': mod('LogModule', 'providers: [LogService], exports: [LogService]', "import { LogService } from './log.service';\n"), 'src/log/log.service.ts': inj('LogService'),
    'src/mail/mail.module.ts': mod('MailModule', 'imports: [DbModule], providers: [MailService, DbService, TimerService, BootService], exports: [MailService]', "import { DbModule } from '../db/db.module';\nimport { DbService } from '../db/db.service';\nimport { MailService } from './mail.service';\nimport { TimerService } from './timer.service';\nimport { BootService } from './boot.service';\n"),
    'src/mail/mail.service.ts': inj('MailService', 'constructor(private db: DbService) {}', "import { DbService } from '../db/db.service';\n"),
    'src/mail/timer.service.ts': inj('TimerService', "@Cron('* * * * *') run() {}", "import { Cron } from '@nestjs/schedule';\n"), 'src/mail/boot.service.ts': inj('BootService', 'onModuleInit() {}'),
    'src/users/users.module.ts': mod('UsersModule', 'imports: [MailModule, DbModule, LogModule], controllers: [UsersController], providers: [UsersService, LostService]', "import { MailModule } from '../mail/mail.module';\nimport { DbModule } from '../db/db.module';\nimport { LogModule } from '../log/log.module';\nimport { UsersController } from './users.controller';\nimport { UsersService } from './users.service';\nimport { LostService } from './lost.service';\n"),
    'src/users/users.controller.ts': `${nest}import { UsersService } from './users.service';\nimport { LogGuard } from './log.guard';\n@UseGuards(LogGuard)\n@Controller('users')\nexport class UsersController { constructor(private users: UsersService) {} @Get() all() {} }\n`,
    'src/users/users.service.ts': inj('UsersService', 'constructor(private mail: MailService) {}', "import { MailService } from '../mail/mail.service';\n"),
    'src/users/log.guard.ts': inj('LogGuard', 'constructor(private log: LogService) {}', "import { LogService } from '../log/log.service';\n"),
    'src/users/lost.service.ts': inj('LostService'), 'src/users/lost.service.spec.ts': "import { LostService } from './lost.service';\nLostService;\n",
  });
  assert.deepEqual(dead(m), ['src/users/lost.service.ts']);
  // LogModule is needed by the guard. Mail makes its own DbService, so nobody asks for DbModule's.
  assert.deepEqual(m.clean().spare.map((s) => [s.at, s.n, s.kind]), [['MailModule', 'DbModule', 'inject'], ['UsersModule', 'DbModule', 'inject']]);
  assert.deepEqual(m.knots().repeated.map((r) => [r.n, r.at.map((a) => a.n), r.exported]), [['DbService', ['DbModule', 'MailModule'], ['DbModule']]]);
});

test('what git ignores is generated, not broken', async () => {
  const m = await project({ 'package.json': { scripts: { start: 'node src/a.ts' } }, '.gitignore': '/gen\n', 'tsconfig.json': { compilerOptions: { paths: { '@db/*': ['./gen/*'] } } }, 'src/a.ts': "import { x } from '@db/client';\nimport { y } from './nope';\nx; y;\n" });
  assert.deepEqual(m.knots().broken.map((b) => b.s), ['./nope']);
});

test('templates and selectors are read the way Angular reads them', () => {
  const t = readTemplate('<!-- <x-no> -->\n<a-b *ngFor="let i of list; trackBy: f" [x]="a > 1 ? \'<c-d>\' : b || c" (y)="z()" [(w)]="q" class="big">{{ v | one | two: 3 }}</a-b>\n@if (s | three) { <img src=x/> }');
  assert.deepEqual(t.tags, ['a-b', 'img']);
  assert.deepEqual(t.pipes, ['one', 'two', 'three']);
  for (const a of ['ngFor', 'ngForOf', 'ngForTrackBy', 'x', 'y', 'w', 'src']) assert.ok(t.attrs.includes(a), a);
  assert.deepEqual([t.els[0][1], t.els[0][2].includes('wChange'), t.classes], [2, true, ['big']]);
  assert.deepEqual(readSelector('button[appX], app-y:not(.z), .k'), [{ tag: 'button', attrs: ['appX'], classes: [] }, { tag: 'app-y', attrs: [], classes: [] }, { tag: null, attrs: [], classes: ['k'] }]);
});

test('a list of classes that code shows by itself is a real use, and the line given is the one to delete', async () => {
  const m = await project({ ...ngApp,
    'src/app.module.ts': `${ng}import { AppComponent } from './app.component';\nimport { OneComponent } from './one.component';\nimport { OldComponent } from './old.component';\n@NgModule({\n  declarations: [\n    AppComponent,\n    OneComponent,\n    OldComponent\n  ], bootstrap: [AppComponent] })\nexport class AppModule {}\n`,
    'src/tabs.ts': "import { OneComponent } from './one.component';\nexport const TABS = [OneComponent];\n",
    'src/app.component.ts': comp('AppComponent', 'app-root', { head: "import { TABS } from './tabs';\n", tpl: '<ng-container *ngComponentOutlet="tabs[0]" />', body: 'tabs = TABS;' }),
    'src/one.component.ts': comp('OneComponent', 'app-one'), 'src/old.component.ts': comp('OldComponent', 'app-old') });
  assert.deepEqual(dead(m), ['src/old.component.ts']);
  assert.deepEqual(m.clean().files[0].reg, [{ p: 'src/app.module.ts', l: 9 }]);
});
