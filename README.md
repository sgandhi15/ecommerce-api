> NOTE: fixed problem with e2e tests by using randomUUID from crypto module instead of uuid library and also changed connection string in env example so that it works with docker compose

## EDIT: To run tests in running containers

- navigate to `ecommerce-api` directory
- run `docker exec -t -i ecommerce-nest-api /bin/bash` to get into the container
- run `npm run test:e2e` to run the tests

---

## Project Setup

1. Clone the repository
2. copy .env.example to .env and you dont need to change anything
3. run `docker compose up -d` to start the containers
4. Navigate to `http://localhost:8081` to access the mongo express admin panel
5. Navigate to `http://localhost:3000/api` to access the swagger documentation
6. Navigate to `http://localhost:3000/flow` to watch how a request moves through the system

## Request flow visualizer

`flow/` is a small static site that explains the API without needing it to run. The API serves the built page at `http://localhost:3000/flow`.

It is one page: an animated diagram of the system, drawn like a technical drawing (dark, dark-only). Pick any of the API's 24 operations and watch the request travel through the AuthGuard, the ValidationPipe, the modules, the event bus and MongoDB, with an explanation of each step. The outcome buttons show how each operation fails, with its status code. Every operation and outcome has its own link (`#login`, `#login/<outcome>`), and switching is instant, with no network.

The player is one button (play, pause, and replay at the end) and a track with a segment per step: click a segment to jump to it. Space plays and pauses, and the arrow keys step back and forth.

- **1280px and wider:** the endpoint sidebar, the diagram and a title block with the legend.
- **1024–1279px:** the sidebar becomes an endpoint picker that opens a drawer.
- **Below 1024px (phones, tablets upright):** the diagram turns portrait and shows only the modules and collections the chosen operation touches. The explanation and the player are docked at the bottom, and you can swipe the explanation to step.

### Working on it

```bash
pnpm --dir flow install   # once
pnpm dev:flow             # live-reloading dev server: http://localhost:4321/flow/
pnpm build:flow           # type-check and build into public/flow (what the API serves)
pnpm test:flow            # Playwright tests against the built site (uses your installed Google Chrome)
```

It is also live at **https://sarthak.page/ecommerce-api/**, on Cloudflare: `pnpm deploy:flow` builds a copy for that path into `flow/dist-cf` and deploys it with Wrangler. That copy is served by a static-assets Worker (`flow/wrangler.jsonc`) on the `sarthak.page/ecommerce-api*` routes; the rest of sarthak.page is untouched. Check the live site with `FLOW_TEST_URL=https://sarthak.page/ecommerce-api/ pnpm test:flow`.

`public/flow` is build output and is not committed. Run `pnpm build:flow` once before opening `/flow` from `pnpm start:dev`. The Docker image builds the site itself.

How it is put together:

- It's built with [Astro](https://astro.build). Every page is static HTML generated at build time, including the diagram and the whole reference. The only JavaScript is the flow player, a [Svelte](https://svelte.dev) component in `flow/src/components/flow/`, plus a few small scripts for the sidebar and tabs.
- `flow/src/layouts/Shell.astro` is the page frame (header, tabs, sidebar, content) that every page shares, so the frame is identical on every page. Spacing and colours are design tokens in `flow/src/styles/tokens.css`. Fitting the flow page to the window is plain CSS (see the top of `flow/src/styles/flow.css`); nothing measures the window in JavaScript.
- The flows are data in `flow/src/data/scenarios.js`. When you add an endpoint, add its flow there too.
- The reference reads `flow/src/data/openapi.json`, a saved copy of the Swagger document. After changing the API, start the app and run `pnpm docs:openapi`, then `pnpm build:flow`.
- `flow/tests/` checks that the layout fits the window and stays still while a flow plays, at ten common window sizes. It also checks navigation (no reloads, tabs, links, the back button, small screens) and playback.

---

## And here is the initial db design

![Initial DB Design](./docs/initial-db-design.png)

---

## And instead of me making you read through the code and you trying to understand what I did for each feature, I will show you the video demo

[![!Video Demo](./docs/sc.png)](https://www.youtube.com/watch?v=XNixd1viBdc)

click the image to watch the video

---

# E-Commerce API - Technical Documentation

## Project Overview

This is a comprehensive e-commerce API built with **NestJS**, featuring a modern microservices-inspired architecture with event-driven communication, comprehensive testing, and containerized deployment.

### Database & ODM

- **MongoDB** - Document database
- **Mongoose** - MongoDB object modeling

**Why MongoDB + Mongoose?**

- Schema flexibility for evolving product catalogs
- Mongoose provides schema validation and middleware hooks
- Easy horizontal scaling for growing businesses

### Authentication & Security

- **JWT (JSON Web Tokens)** - Stateless authentication
- **bcrypt** - Password hashing
- **Custom AuthGuard** - Route protection
- **Role-based access control** (User/Admin roles)
- Request sanitization with ValidationPipe
- Input validation with class-validator

### Event-Driven Architecture

- **@nestjs/event-emitter** - Internal event system
- **Custom RequestResponseService** - Pub/Sub pattern implementation
- **Decoupled module communication** - Services communicate via events

### Testing Strategy

- **Jest** - Testing framework
- **Supertest** - HTTP assertion library for E2E tests
- **Custom test helpers** - Reusable authentication and setup utilities
- **Comprehensive E2E coverage** - Full user flows tested

**Testing Philosophy:**

- **E2E over unit tests** for API validation
- **Real database integration** tests with cleanup
- **Authentication flow validation**
- **Error scenario coverage**
- **Helper functions** for test maintainability

### Containerization & Deployment

- **Docker** - Application containerization
- **Docker Compose** - Multi-service orchestration
- **MongoDB container** - Database in container
- **Mongo Express** - Database admin interface
- **Health checks** - Service monitoring

### API Documentation

- **Swagger/OpenAPI 3.0** - Interactive API documentation
- **Automatic generation** from TypeScript decorators

## Development Approach Analysis

### Phase 1: Foundation Setup

**Approach:** Infrastructure-first development

- Started with containerization setup (Docker, Docker Compose)
- Added configuration management early
- Set up API documentation framework
- Established development environment

### Phase 2: Core User Management

**Approach:** User-centric development

- Built authentication system as foundation
- Implemented CRUD operations systematically
- Added validation and security early
- Included pagination for scalability

### Phase 3: Authentication & Authorization

**Approach:** Security-first implementation

- JWT-based authentication
- Role-based access control
- Guard implementation for route protection

### Phase 4: Product Management

**Approach:** Admin-controlled inventory

- Admin-only product creation/modification
- Complete CRUD operations
- Schema validation for product data

### Phase 5: Shopping Cart

**Approach:** User-centric shopping experience

- Cart as separate domain
- Item management within carts
- Comprehensive cart operations

### Phase 6: Order Processing

**Approach:** Event-driven order processing

- Event emitter integration
- Order lifecycle management
- Integration with cart system

### Phase 7: Event-Driven Refactoring

**Approach:** Architectural evolution

- Migrated to event-driven architecture
- Improved module decoupling
- Enhanced scalability preparation

### Phase 8: Testing & Quality Assurance

**Approach:** Comprehensive testing strategy

- E2E testing for critical user flows
- Test helpers for maintainability
- Best practices implementation
