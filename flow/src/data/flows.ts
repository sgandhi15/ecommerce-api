/*
 * Demo content: one Flow per API endpoint, each with a success outcome and at
 * most two instructive failures. Data model and route notation: src/lib/types.ts.
 * Facts follow the NestJS code in ../src (guards, DTOs, services, events).
 */
import type { Flow, ModuleId, Outcome, Packet, PacketKind, Step } from '../lib/types';

/* ---- Builders ------------------------------------------------------ */

const STATUS: Record<number, string> = {
  200: 'OK',
  201: 'Created',
  400: 'Bad Request',
  401: 'Unauthorized',
  404: 'Not Found',
  409: 'Conflict',
  500: 'Server Error',
};

const pkt = (route: string | string[], label: string, kind: PacketKind): Packet => ({
  route: typeof route === 'string' ? [route] : route,
  label,
  kind,
});

const step = (title: string, text: string, beats: Packet[][] = [], focus?: string): Step =>
  focus ? { title, text, beats, focus } : { title, text, beats };

const outcome = (id: string, label: string, status: number, steps: Step[]): Outcome => ({
  id,
  label,
  status,
  steps,
});

/** A Mongoose query to a module's collection and its result coming back. */
const db = (m: ModuleId, query: string, result: string): Packet[][] => [
  [pkt(`db:${m}`, query, 'db')],
  [pkt(`~db:${m}`, result, 'db')],
];

const ev = (from: ModuleId, to: ModuleId, name: string): Packet =>
  pkt(`bus:${from}>${to}`, name, 'evt');

/** Request/response over EventEmitter2: `<name>.request`, the handler's query, `<name>.response`. */
const ask = (from: ModuleId, to: ModuleId, name: string, query: string, result: string): Packet[][] => [
  [ev(from, to, `${name}.request`)],
  ...db(to, query, result),
  [ev(to, from, `${name}.response`)],
];

const GUARD_TEXT =
  '@UseGuards(AuthGuard) reads "Authorization: Bearer <jwt>" and checks it with JwtService.verifyAsync(). The payload { sub, role } lands on request.user.';

/** Sidebar group of each module's endpoints. */
const GROUP: Record<ModuleId, string> = {
  users: 'Users', auth: 'Auth', products: 'Products', carts: 'Cart', orders: 'Orders', app: 'App',
};

interface Meta {
  id: string;
  name: string;
  /** "METHOD /path" */
  route: `${Flow['method']} /${string}`;
  module: ModuleId;
  guarded: boolean;
  /** controller method that handles the route */
  ctrl: string;
  /** what ValidationPipe checks; only for routes with a body */
  dto?: string;
  /** replaces the generated caption of the step that reaches the controller */
  entry?: string;
}

interface Kit {
  /** steps that carry the request from the client into the controller */
  inbound: Step[];
  /** the response packet: module -> (pipe, guard) -> client */
  res(status: number): Packet;
  /** final step carrying res(status) */
  reply(status: number, title: string, text: string): Step;
  /** 401 thrown by the AuthGuard */
  noToken(): Outcome;
  /** 400 thrown by the ValidationPipe */
  badBody(text: string): Outcome;
}

const flows: Flow[] = [];

function endpoint(meta: Meta, build: (k: Kit) => Outcome[]): void {
  const { module: m, guarded, dto, ctrl } = meta;
  const [method, path] = meta.route.split(' ') as [Flow['method'], string];
  // packet label: long path params shortened to {id} so the label stays small
  const label = meta.route.replace('{productId}', '{id}');
  const guardStep = step('AuthGuard checks the JWT', GUARD_TEXT, [[pkt('c-g', label, 'req')]]);
  const toPipe = guarded ? 'g-p' : 'c-p';
  const toClient = guarded ? ['~g-p', '~c-g'] : ['~c-p'];

  const entryText =
    meta.entry ??
    (dto
      ? `${dto} Then ${ctrl} runs.`
      : guarded
        ? `No body to check, so ${ctrl} runs.`
        : `No @UseGuards and no body: straight to ${ctrl}.`);
  const entryTitle = dto
    ? 'ValidationPipe checks the body'
    : guarded
      ? 'Into the controller'
      : 'Public route, no guard';
  const entry = step(entryTitle, entryText, [[pkt([toPipe, `p-${m}`], label, 'req')]]);

  const kit: Kit = {
    inbound: guarded ? [guardStep, entry] : [entry],
    res: (status) => pkt([`~p-${m}`, ...toClient], `${status} ${STATUS[status]}`, status < 400 ? 'res' : 'err'),
    reply: (status, title, text) => step(title, text, [[kit.res(status)]]),
    noToken: () =>
      outcome('no-token', 'No / invalid token', 401, [
        guardStep,
        step(
          '401 at the guard',
          'No token, a bad signature, or older than 1 hour: AuthGuard throws UnauthorizedException. The controller never runs.',
          [[pkt('~c-g', '401 Unauthorized', 'err')]],
        ),
      ]),
    badBody: (text) =>
      outcome('invalid', 'Invalid body', 400, [
        ...(guarded ? [guardStep] : []),
        step('ValidationPipe checks the body', dto ?? '', [[pkt(toPipe, label, 'req')]]),
        step('400 at the pipe', text, [[pkt(toClient, '400 Bad Request', 'err')]]),
      ]),
  };

  flows.push({ id: meta.id, group: GROUP[m], name: meta.name, method, path, module: m, guarded, outcomes: build(kit) });
}

/* ---- Users --------------------------------------------------------- */

endpoint(
  { id: 'register', name: 'Register a user', route: 'POST /users', module: 'users', guarded: false,
    ctrl: 'UsersController.create()',
    dto: 'CreateUserDto: name 3–20 chars, valid email, strong password. whitelist: true strips unknown fields.' },
  (k) => {
    const emailCheck = (result: string) =>
      step('Is the email taken?', 'UsersService runs a Mongoose findOne() on the email before creating anything.',
        db('users', 'findOne({ email })', result));
    return [
      outcome('ok', 'Success', 201, [
        ...k.inbound,
        emailCheck('null'),
        step('Hash and save', 'bcrypt.hash(password, 12) runs first; only the hash is stored. role defaults to "user".',
          db('users', 'save()', 'new user')),
        k.reply(201, 'Created, without the password', 'The password field is removed from the saved user before it is returned.'),
      ]),
      outcome('taken', 'Email taken', 409, [
        ...k.inbound,
        emailCheck('existing user'),
        k.reply(409, 'Conflict', 'The email already exists, so UsersService throws ConflictException. Nothing is hashed or saved.'),
      ]),
      k.badBody('Here the password is too weak. The pipe throws BadRequestException listing every failed rule; the controller never runs.'),
    ];
  },
);

endpoint(
  { id: 'list-users', name: 'List users', route: 'GET /users', module: 'users', guarded: false,
    ctrl: 'UsersController.findAll()',
    entry: 'Public route, no body. UsersController.findAll() clamps page to ≥ 1 and limit to 1–100.' },
  (k) => [
    outcome('ok', 'Success', 200, [
      ...k.inbound,
      step(
        'Page and count together',
        'Promise.all runs find() with select("-password") and countDocuments() in parallel.',
        [
          [pkt('db:users', 'find().skip().limit()', 'db'), pkt('db:users', 'countDocuments()', 'db')],
          [pkt('~db:users', 'users[]', 'db'), pkt('~db:users', 'total', 'db')],
        ],
      ),
      k.reply(200, 'Users plus pagination', 'The page of users comes back with totalPages, hasNextPage and hasPreviousPage.'),
    ]),
  ],
);

endpoint(
  { id: 'count-users', name: 'Count users', route: 'GET /users/count', module: 'users', guarded: false,
    ctrl: 'UsersController.getUserCount()',
    entry: 'Public route, no body. "count" is declared before :id, so UsersController.getUserCount() matches.' },
  (k) => [
    outcome('ok', 'Success', 200, [
      ...k.inbound,
      step('Count the documents', 'UsersService runs countDocuments() on the users collection.', db('users', 'countDocuments()', '42')),
      k.reply(200, 'A bare number', 'The body is just the number, with no wrapper object.'),
    ]),
  ],
);

endpoint(
  { id: 'user-by-email', name: 'Get user by email', route: 'GET /users/email/{email}', module: 'users', guarded: false,
    ctrl: 'UsersController.findByEmail()' },
  (k) => {
    const lookup = (result: string) =>
      step('Find by email', 'findOne({ email }) with select("-password"), so the hash never leaves MongoDB.',
        db('users', 'findOne({ email })', result));
    return [
      outcome('ok', 'Success', 200, [
        ...k.inbound,
        lookup('user'),
        k.reply(200, 'The user goes back', 'Name, email and role; never the password hash.'),
      ]),
      outcome('not-found', 'Unknown email', 404, [
        ...k.inbound,
        lookup('null'),
        k.reply(404, 'User not found', 'Nothing matched, so UsersService throws NotFoundException.'),
      ]),
    ];
  },
);

endpoint(
  { id: 'user-by-id', name: 'Get user by id', route: 'GET /users/{id}', module: 'users', guarded: false,
    ctrl: 'UsersController.findById()',
    entry: 'Public route, no body. UsersController.findById() first checks Types.ObjectId.isValid(id).' },
  (k) => {
    const lookup = (result: string) =>
      step('Find by id', 'findById(id) with select("-password").', db('users', 'findById(id)', result));
    return [
      outcome('ok', 'Success', 200, [
        ...k.inbound,
        lookup('user'),
        k.reply(200, 'The user goes back', 'Name, email and role; never the password hash.'),
      ]),
      outcome('bad-id', 'Malformed id', 400, [
        ...k.inbound,
        k.reply(400, 'Rejected by the controller', 'Not a valid ObjectId, so the controller throws BadRequestException. MongoDB is never asked.'),
      ]),
      outcome('not-found', 'No such user', 404, [
        ...k.inbound,
        lookup('null'),
        k.reply(404, 'User not found', 'The id is well-formed but unused, so UsersService throws NotFoundException.'),
      ]),
    ];
  },
);

endpoint(
  { id: 'update-user', name: 'Update a user', route: 'PUT /users/{id}', module: 'users', guarded: false,
    ctrl: 'UsersController.update()',
    dto: 'UpdateUserDto: every field optional, but sent fields follow the registration rules.' },
  (k) => {
    const checks = (other: string) =>
      step('Check before writing', 'findById() loads the user. The email is changing, so findOne() checks no other user has it.',
        [...db('users', 'findById(id)', 'user'), ...db('users', 'findOne({ email })', other)]);
    return [
      outcome('ok', 'Success', 200, [
        ...k.inbound,
        checks('null'),
        step('Write the changes', 'findByIdAndUpdate(id, dto, { new: true }) saves and returns the user. A new password is bcrypt-hashed first.',
          db('users', 'findByIdAndUpdate()', 'updated user')),
        k.reply(200, 'The updated user', 'The document as it now is in MongoDB, without the password.'),
      ]),
      outcome('taken', 'Email taken', 409, [
        ...k.inbound,
        checks('another user'),
        k.reply(409, 'Conflict', 'Someone else has that email, so UsersService throws ConflictException. Nothing is written.'),
      ]),
    ];
  },
);

endpoint(
  { id: 'delete-user', name: 'Delete a user', route: 'DELETE /users/{id}', module: 'users', guarded: false,
    ctrl: 'UsersController.remove()',
    entry: 'No @UseGuards, so anyone can call this. UsersController.remove() checks the ObjectId first.' },
  (k) => {
    const exists = (result: string) =>
      step('Does the user exist?', 'UsersService.delete() runs findById() first, so it can answer 404.',
        db('users', 'findById(id)', result));
    return [
      outcome('ok', 'Success', 200, [
        ...k.inbound,
        exists('user'),
        step('Delete it', "findByIdAndDelete() removes the document. The user's cart and orders are left alone.",
          db('users', 'findByIdAndDelete(id)', 'deleted')),
        k.reply(200, 'Empty 200', 'delete() returns nothing, so the body is empty.'),
      ]),
      outcome('not-found', 'No such user', 404, [
        ...k.inbound,
        exists('null'),
        k.reply(404, 'User not found', 'UsersService throws NotFoundException.'),
      ]),
    ];
  },
);

/* ---- Auth ---------------------------------------------------------- */

endpoint(
  { id: 'login', name: 'Log in', route: 'POST /auth/login', module: 'auth', guarded: false,
    ctrl: 'AuthController.login()', dto: 'LoginDto: a valid email and a non-empty password.' },
  (k) => {
    const fetchUser = (found: boolean) =>
      step(
        'Auth asks Users directly',
        'AuthModule imports UsersModule, so AuthService calls UsersService.findByEmailWithId() directly. No event bus here.',
        [
          [pkt('auth-users', 'findByEmailWithId()', 'req')],
          ...db('users', 'findOne({ email })', found ? 'user + hash' : 'null'),
          [found ? pkt('~auth-users', 'user', 'res') : pkt('~auth-users', 'NotFoundException', 'err')],
        ],
      );
    return [
      outcome('ok', 'Success', 201, [
        ...k.inbound,
        fetchUser(true),
        step(
          'Check password, sign JWT',
          'bcrypt.compare() matches the hash. JwtService signs { sub: email, role }, valid for 1 hour.',
          [],
          'auth',
        ),
        k.reply(201, 'The token goes back', '{ access_token }. A POST answers 201 by default; the client sends the token as a Bearer header.'),
      ]),
      outcome('wrong-password', 'Wrong password', 401, [
        ...k.inbound,
        fetchUser(true),
        step('Password check fails', 'bcrypt.compare() returns false, so AuthService throws UnauthorizedException.', [], 'auth'),
        k.reply(401, 'Invalid credentials', 'No token is signed.'),
      ]),
      outcome('unknown-email', 'Unknown email', 404, [
        ...k.inbound,
        fetchUser(false),
        k.reply(404, '404, not 401', 'findByEmailWithId() throws NotFoundException and nothing catches it. The password is never compared.'),
      ]),
    ];
  },
);

endpoint(
  { id: 'profile', name: 'Get my profile', route: 'GET /auth/profile', module: 'auth', guarded: true,
    ctrl: 'AuthController.profile()' },
  (k) => [
    outcome('ok', 'Success', 200, [
      ...k.inbound,
      k.reply(200, 'request.user goes back', 'No database call: the body is the payload the guard decoded, { sub, role, iat, exp }.'),
    ]),
    k.noToken(),
  ],
);

/* ---- Products ------------------------------------------------------ */

const adminCheck = (text: string) => step('Admins only', text, [], 'products');

endpoint(
  { id: 'create-product', name: 'Create a product', route: 'POST /products', module: 'products', guarded: true,
    ctrl: 'ProductsController.create()',
    dto: 'CreateProductDto: name, description and image non-empty strings; price a number; stock positive.' },
  (k) => [
    outcome('ok', 'Success (admin)', 201, [
      ...k.inbound,
      adminCheck('The controller reads request.user.role, set by the guard. It is "admin", so it continues.'),
      step('Insert the product', 'ProductsService.create() saves a new document.', db('products', 'save()', 'product')),
      k.reply(201, 'The product goes back', 'With its new _id, which carts and orders refer to.'),
    ]),
    outcome('not-admin', 'Not an admin', 401, [
      ...k.inbound,
      adminCheck('The token is valid but role is "user". The controller throws UnauthorizedException.'),
      k.reply(401, '401, not 403', 'The role check is a plain if in the controller. MongoDB is never touched.'),
    ]),
    k.noToken(),
  ],
);

endpoint(
  { id: 'list-products', name: 'List products', route: 'GET /products', module: 'products', guarded: false,
    ctrl: 'ProductsController.findAll()',
    entry: 'Public route, no body. ProductsController.findAll() clamps page to ≥ 1 and limit to 1–100.' },
  (k) => [
    outcome('ok', 'Success', 200, [
      ...k.inbound,
      step(
        'Page and count together',
        'Promise.all runs the page query and countDocuments() in parallel: one round trip instead of two.',
        [
          [pkt('db:products', 'find().skip().limit()', 'db'), pkt('db:products', 'countDocuments()', 'db')],
          [pkt('~db:products', 'products[]', 'db'), pkt('~db:products', 'total', 'db')],
        ],
      ),
      k.reply(200, 'Products plus pagination', 'The page of products comes back with totalPages, hasNextPage and hasPreviousPage.'),
    ]),
  ],
);

endpoint(
  { id: 'count-products', name: 'Count products', route: 'GET /products/count', module: 'products', guarded: false,
    ctrl: 'ProductsController.getProductCount()',
    entry: 'Public route, no body. "count" is declared before :id, so ProductsController.getProductCount() matches.' },
  (k) => [
    outcome('ok', 'Success', 200, [
      ...k.inbound,
      step('Count the documents', 'ProductsService runs countDocuments() on the products collection.', db('products', 'countDocuments()', '17')),
      k.reply(200, 'A bare number', 'The body is just the number, with no wrapper object.'),
    ]),
  ],
);

endpoint(
  { id: 'get-product', name: 'Get a product', route: 'GET /products/{id}', module: 'products', guarded: false,
    ctrl: 'ProductsController.findById()',
    entry: 'Public route, no body. Unlike the users routes, ProductsController.findById() does not check the ObjectId.' },
  (k) => {
    const lookup = (result: string) =>
      step('Find by id', 'ProductsService runs findById(id) on the products collection.', db('products', 'findById(id)', result));
    return [
      outcome('ok', 'Success', 200, [
        ...k.inbound,
        lookup('product'),
        k.reply(200, 'The product goes back', 'Including its current stock, which carts and orders check later.'),
      ]),
      outcome('not-found', 'No such product', 404, [
        ...k.inbound,
        lookup('null'),
        k.reply(404, 'Product not found', 'Nothing has that id, so ProductsService throws NotFoundException.'),
      ]),
      outcome('bad-id', 'Malformed id', 500, [
        ...k.inbound,
        step('The id cannot be cast', 'Mongoose cannot turn "abc" into an ObjectId and throws a CastError before querying.', [], 'products'),
        k.reply(500, '500, not 400', 'Nothing catches the CastError, so Nest falls back to a generic 500.'),
      ]),
    ];
  },
);

endpoint(
  { id: 'update-product', name: 'Update a product', route: 'PUT /products/{id}', module: 'products', guarded: true,
    ctrl: 'ProductsController.update()',
    dto: 'UpdateProductDto. Its fields are not @IsOptional, so the whole product must be sent.' },
  (k) => {
    const checks = (text: string) => step('Valid id, and admin?', text, [], 'products');
    const passed = checks('The controller checks Types.ObjectId.isValid(id), then request.user.role is "admin". Both pass.');
    return [
      outcome('ok', 'Success (admin)', 200, [
        ...k.inbound,
        passed,
        step('Find and update', 'findByIdAndUpdate(id, dto, { new: true }) writes and returns the product in one call.',
          db('products', 'findByIdAndUpdate()', 'updated product')),
        k.reply(200, 'The updated product', 'Carts keep the name and price they copied when the item was added.'),
      ]),
      outcome('not-admin', 'Not an admin', 401, [
        ...k.inbound,
        checks('The id is valid, but role is "user", so the controller throws UnauthorizedException.'),
        k.reply(401, 'Not authorized', 'The guard let the request in; the role check stopped it. MongoDB is never touched.'),
      ]),
    ];
  },
);

endpoint(
  { id: 'delete-product', name: 'Delete a product', route: 'DELETE /products/{id}', module: 'products', guarded: true,
    ctrl: 'ProductsController.delete()',
    entry: 'No body to check. ProductsController.delete() checks the ObjectId first.' },
  (k) => {
    const exists = (text: string, result: string) => step('Exists, then admin?', text, db('products', 'findById(id)', result));
    return [
      outcome('ok', 'Success (admin)', 200, [
        ...k.inbound,
        exists('The controller calls findById() before it checks request.user.role. The product exists; the role is "admin".', 'product'),
        step('Delete it', 'ProductsService.delete() runs findById() again, then findByIdAndDelete().',
          [...db('products', 'findById(id)', 'product'), ...db('products', 'findByIdAndDelete(id)', 'deleted')]),
        k.reply(200, 'Empty 200', 'delete() returns nothing, so the body is empty.'),
      ]),
      outcome('not-admin', 'Not an admin', 401, [
        ...k.inbound,
        exists('The product exists, but role is "user": UnauthorizedException. Nothing is deleted.', 'product'),
        k.reply(401, 'Not authorized', 'The guard let the request in; the role check in the controller stopped it.'),
      ]),
      outcome('not-found', 'No such product', 404, [
        ...k.inbound,
        exists('findById() finds nothing and throws NotFoundException, before the role is checked.', 'null'),
        k.reply(404, 'Product not found', 'Because existence is checked first, even a non-admin learns whether a product exists.'),
      ]),
    ];
  },
);

/* ---- Cart ---------------------------------------------------------- */

/** CartsService.getUserCart(): resolve the user over the bus, then read the cart. */
const findCart = (found = 'cart') =>
  step("Find the user's cart", 'Carts are keyed by user _id, but the token holds the email. Carts asks Users over the bus, then loads the cart.',
    [...ask('carts', 'users', 'user.lookup', 'findOne({ email })', 'user'), ...db('carts', 'findOne({ userId })', found)]);

const productLookup = (text: string, result: string) =>
  step('Carts asks Products', text, ask('carts', 'products', 'product.lookup', 'findById(productId)', result));

endpoint(
  { id: 'add-to-cart', name: 'Add to cart', route: 'POST /cart/items', module: 'carts', guarded: true,
    ctrl: 'CartsController.addItem()', dto: 'AddToCartDto: productId a non-empty string, quantity a positive number.' },
  (k) => {
    const LOOKUP =
      'Carts never imports ProductsService. It emits product.lookup.request via EventEmitter2 and awaits the matching response (10 s timeout).';
    return [
      outcome('ok', 'Success', 201, [
        ...k.inbound,
        productLookup(LOOKUP, 'product'),
        { ...findCart(), title: 'Stock ok, find the cart', text: 'Stock 25 ≥ 2, so continue. Carts asks Users for the _id over the bus, then loads the cart.' },
        step('Add the item, save', 'The line is added (or its quantity raised), totalAmount is recalculated, and save() writes the cart.',
          db('carts', 'save()', 'cart')),
        k.reply(201, 'The updated cart', 'Each line keeps the product name and unit price from when it was added.'),
      ]),
      outcome('no-stock', 'Not enough stock', 400, [
        ...k.inbound,
        productLookup(LOOKUP, 'product (stock 1)'),
        k.reply(400, 'Insufficient stock', 'Stock is 1 but quantity is 2, so Carts throws BadRequestException. The cart is never loaded.'),
      ]),
      outcome('no-product', 'Product not found', 404, [
        ...k.inbound,
        productLookup(LOOKUP, 'null'),
        k.reply(404, 'Product not found', 'The response carried product: null, so Carts throws NotFoundException.'),
      ]),
    ];
  },
);

endpoint(
  { id: 'view-cart', name: 'View my cart', route: 'GET /cart', module: 'carts', guarded: true,
    ctrl: 'CartsController.getUserCart()' },
  (k) => [
    outcome('ok', 'Success', 200, [
      ...k.inbound,
      findCart(),
      k.reply(200, 'The cart goes back', 'Items with the name and unit price copied when each was added, plus totalAmount.'),
    ]),
    outcome('first-visit', 'First visit', 200, [
      ...k.inbound,
      findCart('null'),
      step('Create an empty cart', 'No cart yet, so CartsService creates one: no items, total 0.', db('carts', 'save()', 'new cart')),
      k.reply(200, 'Never a 404 here', 'A missing cart is simply created and returned.'),
    ]),
  ],
);

endpoint(
  { id: 'update-cart-item', name: 'Change a quantity', route: 'PATCH /cart/items/{productId}', module: 'carts', guarded: true,
    ctrl: 'CartsController.updateItemQuantity()', dto: 'UpdateCartItemDto: quantity is a number, at least 1.' },
  (k) => [
    outcome('ok', 'Success', 200, [
      ...k.inbound,
      findCart(),
      productLookup('The product is in the cart. Carts asks Products for its current stock over the bus.', 'product'),
      step('Set quantity, save', 'Stock is enough. The line total and totalAmount are recalculated, and the cart is saved.',
        db('carts', 'save()', 'cart')),
      k.reply(200, 'The updated cart', 'The unit price stays the one copied when the item was first added.'),
    ]),
    outcome('not-in-cart', 'Not in the cart', 404, [
      ...k.inbound,
      findCart(),
      k.reply(404, 'Not found in cart', 'No line has this productId, so Carts throws NotFoundException. Products is never asked.'),
    ]),
  ],
);

endpoint(
  { id: 'remove-cart-item', name: 'Remove an item', route: 'DELETE /cart/items/{productId}', module: 'carts', guarded: true,
    ctrl: 'CartsController.removeItem()' },
  (k) => [
    outcome('ok', 'Success', 200, [
      ...k.inbound,
      findCart(),
      step('Remove the line, save', 'The line is spliced out, totalAmount recalculated, and the cart saved. No stock check is needed.',
        db('carts', 'save()', 'cart')),
      k.reply(200, 'The updated cart', 'The cart document stays, even when its last item is gone.'),
    ]),
    outcome('not-in-cart', 'Not in the cart', 404, [
      ...k.inbound,
      findCart(),
      k.reply(404, 'Not found in cart', 'No line has this productId, so Carts throws NotFoundException. Nothing is saved.'),
    ]),
  ],
);

endpoint(
  { id: 'clear-cart', name: 'Clear my cart', route: 'DELETE /cart', module: 'carts', guarded: true,
    ctrl: 'CartsController.clearCart()' },
  (k) => [
    outcome('ok', 'Success', 200, [
      ...k.inbound,
      findCart(),
      step('Empty it, save', 'items = [] and totalAmount = 0, then save(). The cart is emptied, not deleted.', db('carts', 'save()', 'empty cart')),
      k.reply(200, 'The empty cart', 'Placing an order runs this same code through a cart.clear.request event.'),
    ]),
    k.noToken(),
  ],
);

/* ---- Orders -------------------------------------------------------- */

endpoint(
  { id: 'place-order', name: 'Place an order', route: 'POST /orders', module: 'orders', guarded: true,
    ctrl: 'OrdersController.createOrder()',
    dto: 'CreateOrderDto, with the nested ShippingAddressDto: street, city, state, postalCode, country required.' },
  (k) => {
    const askBoth = step(
      'Ask for cart and user',
      'Orders owns neither. Promise.all emits cart.lookup.request and user.lookup.request; Users finds the user and replies.',
      [
        [ev('orders', 'carts', 'cart.lookup.request'), ev('orders', 'users', 'user.lookup.request')],
        ...db('users', 'findOne({ email })', 'user'),
        [ev('users', 'orders', 'user.lookup.response')],
      ],
    );
    const cartReply = (text: string, result: string) =>
      step('Carts finds the cart', text, [
        ...ask('carts', 'users', 'user.lookup', 'findOne({ email })', 'user'),
        ...db('carts', 'findOne({ userId })', result),
        [ev('carts', 'orders', 'cart.lookup.response')],
      ]);
    const CART = 'Carts only has the email too: it asks Users for the _id, reads the cart and replies with its items.';
    const stock = (text: string, result: string) =>
      step('Validate stock', text, ask('orders', 'products', 'stock.validation', 'findById() per line', result));
    const upToCart = [...k.inbound, askBoth];
    return [
      outcome('ok', 'Success', 201, [
        ...upToCart,
        cartReply(CART, 'cart'),
        stock('One stock.validation.request carries every line. Products checks each and answers allValid: true.', 'all in stock'),
        step(
          'Save order, clear cart',
          'A "pending" order numbered ORD-YYYYMMDD-###### is saved. Then cart.clear.request empties the cart, and Orders awaits the reply.',
          [
            ...db('orders', 'save()', 'order'),
            [ev('orders', 'carts', 'cart.clear.request')],
            ...db('carts', 'save({ items: [] })', 'empty cart'),
            [ev('carts', 'orders', 'cart.clear.response')],
          ],
        ),
        step(
          'Announce, then 201',
          'Orders emits order.created (fire-and-forget) and returns the order. ProductsService lowers stock in the background; nobody waits.',
          [
            [ev('orders', 'products', 'order.created')],
            [k.res(201), pkt('db:products', 'save(stock − qty)', 'db')],
          ],
        ),
      ]),
      outcome('empty-cart', 'Cart is empty', 400, [
        ...upToCart,
        cartReply('Carts resolves the user, reads the cart and replies, but items is empty.', 'empty cart'),
        k.reply(400, 'Cart is empty', 'OrdersService throws BadRequestException. Stock is never checked and no order is written.'),
      ]),
      outcome('no-stock', 'Out of stock', 400, [
        ...upToCart,
        cartReply(CART, 'cart'),
        stock('Products finds a line asking for more than is in stock and answers allValid: false.', 'stock too low'),
        k.reply(400, 'Stock validation failed', 'OrdersService throws BadRequestException naming each bad line. No order is saved; the cart is untouched.'),
      ]),
    ];
  },
);

endpoint(
  { id: 'my-orders', name: 'List my orders', route: 'GET /orders', module: 'orders', guarded: true,
    ctrl: 'OrdersController.getUserOrders()',
    entry: 'No body to check. OrdersController.getUserOrders() clamps page to ≥ 1 and limit to 1–50.' },
  (k) => [
    outcome('ok', 'Success', 200, [
      ...k.inbound,
      step('Resolve the user', 'Orders are stored by userId, but the token has the email. Orders asks Users over the bus.',
        ask('orders', 'users', 'user.lookup', 'findOne({ email })', 'user')),
      step(
        'Page and count together',
        'find({ userId }) sorted newest first and countDocuments() run in parallel with Promise.all.',
        [
          [pkt('db:orders', 'find({ userId })', 'db'), pkt('db:orders', 'countDocuments()', 'db')],
          [pkt('~db:orders', 'orders[]', 'db'), pkt('~db:orders', 'total', 'db')],
        ],
      ),
      k.reply(200, 'Your orders, paginated', "Only this user's orders: the userId filter comes from the token, not the request."),
    ]),
    k.noToken(),
  ],
);

endpoint(
  { id: 'get-order', name: 'Get one order', route: 'GET /orders/{id}', module: 'orders', guarded: true,
    ctrl: 'OrdersController.getOrderById()',
    entry: 'No body to check. OrdersController.getOrderById() checks the ObjectId first.' },
  (k) => {
    const load = (result: string) =>
      step('Load the order', 'OrdersService runs findById(id) before it knows whose order it is.', db('orders', 'findById(id)', result));
    const whose = (text: string) =>
      step('Is it yours?', text, ask('orders', 'users', 'user.lookup', 'findOne({ email })', 'user'));
    return [
      outcome('ok', 'Success', 200, [
        ...k.inbound,
        load('order'),
        whose('Orders asks Users for your _id over the bus and compares it with order.userId. They match.'),
        k.reply(200, 'The order goes back', 'Lines and prices exactly as they were when the order was placed.'),
      ]),
      outcome('not-yours', "Someone else's order", 404, [
        ...k.inbound,
        load('order'),
        whose('Orders asks Users for your _id over the bus. order.userId belongs to someone else.'),
        k.reply(404, '404, not 403', 'The service throws NotFoundException, so the response does not reveal that the order exists.'),
      ]),
      outcome('not-found', 'No such order', 404, [
        ...k.inbound,
        load('null'),
        k.reply(404, 'Order not found', 'Nothing has that id, so OrdersService throws NotFoundException without asking Users.'),
      ]),
    ];
  },
);

/* ---- App ----------------------------------------------------------- */

endpoint(
  { id: 'hello', name: 'Say hello', route: 'GET /', module: 'app', guarded: false,
    ctrl: 'AppController.getHello()' },
  (k) => [
    outcome('ok', 'Success', 200, [
      ...k.inbound,
      k.reply(200, 'A plain-text greeting', 'AppService.getHello() returns a string. No guard, DTO, event or database involved.'),
    ]),
  ],
);

export { flows };
export const DEFAULT_FLOW = 'place-order';
