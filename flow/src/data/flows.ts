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

const GUARD_TEXT = 'Verifies the Bearer token and puts { sub, role } on request.user.';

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

  const entryText = meta.entry ?? dto ?? (guarded ? `No body. On to ${ctrl}.` : `No guard, no body. On to ${ctrl}.`);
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
          'Missing, invalid or expired token. The controller never runs.',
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
    dto: 'Name 3–20 chars, valid email, strong password.' },
  (k) => {
    const emailCheck = (result: string) =>
      step('Is the email taken?', 'Checked before anything is created.',
        db('users', 'findOne({ email })', result));
    return [
      outcome('ok', 'Success', 201, [
        ...k.inbound,
        emailCheck('null'),
        step('Hash and save', 'Only the bcrypt hash is stored. Role defaults to "user".',
          db('users', 'save()', 'new user')),
        k.reply(201, 'Created, without the password', 'Password stripped from the response.'),
      ]),
      outcome('taken', 'Email taken', 409, [
        ...k.inbound,
        emailCheck('existing user'),
        k.reply(409, 'Conflict', 'Email already exists. Nothing saved.'),
      ]),
      k.badBody('Weak password. Every failed rule is listed.'),
    ];
  },
);

endpoint(
  { id: 'list-users', name: 'List users', route: 'GET /users', module: 'users', guarded: false,
    ctrl: 'UsersController.findAll()',
    entry: 'Public. Page ≥ 1, limit 1–100.' },
  (k) => [
    outcome('ok', 'Success', 200, [
      ...k.inbound,
      step(
        'Page and count together',
        'Both queries run in parallel.',
        [
          [pkt('db:users', 'find().skip().limit()', 'db'), pkt('db:users', 'countDocuments()', 'db')],
          [pkt('~db:users', 'users[]', 'db'), pkt('~db:users', 'total', 'db')],
        ],
      ),
      k.reply(200, 'Users plus pagination', 'One page, plus total pages and next/previous flags.'),
    ]),
  ],
);

endpoint(
  { id: 'count-users', name: 'Count users', route: 'GET /users/count', module: 'users', guarded: false,
    ctrl: 'UsersController.getUserCount()',
    entry: 'Public. Declared before :id, so "count" matches here.' },
  (k) => [
    outcome('ok', 'Success', 200, [
      ...k.inbound,
      step('Count the documents', 'countDocuments() on users.', db('users', 'countDocuments()', '42')),
      k.reply(200, 'A bare number', 'Just the number.'),
    ]),
  ],
);

endpoint(
  { id: 'user-by-email', name: 'Get user by email', route: 'GET /users/email/{email}', module: 'users', guarded: false,
    ctrl: 'UsersController.findByEmail()' },
  (k) => {
    const lookup = (result: string) =>
      step('Find by email', 'Password excluded in the query.',
        db('users', 'findOne({ email })', result));
    return [
      outcome('ok', 'Success', 200, [
        ...k.inbound,
        lookup('user'),
        k.reply(200, 'The user goes back', 'Name, email, role. No password.'),
      ]),
      outcome('not-found', 'Unknown email', 404, [
        ...k.inbound,
        lookup('null'),
        k.reply(404, 'User not found', 'No user with that email.'),
      ]),
    ];
  },
);

endpoint(
  { id: 'user-by-id', name: 'Get user by id', route: 'GET /users/{id}', module: 'users', guarded: false,
    ctrl: 'UsersController.findById()',
    entry: 'Public. Checks the id is a valid ObjectId.' },
  (k) => {
    const lookup = (result: string) =>
      step('Find by id', 'Password excluded in the query.', db('users', 'findById(id)', result));
    return [
      outcome('ok', 'Success', 200, [
        ...k.inbound,
        lookup('user'),
        k.reply(200, 'The user goes back', 'Name, email, role. No password.'),
      ]),
      outcome('bad-id', 'Malformed id', 400, [
        ...k.inbound,
        k.reply(400, 'Rejected by the controller', 'Not a valid ObjectId. MongoDB never asked.'),
      ]),
      outcome('not-found', 'No such user', 404, [
        ...k.inbound,
        lookup('null'),
        k.reply(404, 'User not found', 'Valid id, but no user has it.'),
      ]),
    ];
  },
);

endpoint(
  { id: 'update-user', name: 'Update a user', route: 'PUT /users/{id}', module: 'users', guarded: false,
    ctrl: 'UsersController.update()',
    dto: 'All fields optional, same rules as sign-up.' },
  (k) => {
    const checks = (other: string) =>
      step('Check before writing', 'Load the user; make sure the new email is free.',
        [...db('users', 'findById(id)', 'user'), ...db('users', 'findOne({ email })', other)]);
    return [
      outcome('ok', 'Success', 200, [
        ...k.inbound,
        checks('null'),
        step('Write the changes', 'Saved in one call. A new password is hashed first.',
          db('users', 'findByIdAndUpdate()', 'updated user')),
        k.reply(200, 'The updated user', 'As saved, without the password.'),
      ]),
      outcome('taken', 'Email taken', 409, [
        ...k.inbound,
        checks('another user'),
        k.reply(409, 'Conflict', 'Email belongs to someone else. Nothing written.'),
      ]),
    ];
  },
);

endpoint(
  { id: 'delete-user', name: 'Delete a user', route: 'DELETE /users/{id}', module: 'users', guarded: false,
    ctrl: 'UsersController.remove()',
    entry: 'No guard: anyone can call this.' },
  (k) => {
    const exists = (result: string) =>
      step('Does the user exist?', 'Looked up first, so it can answer 404.',
        db('users', 'findById(id)', result));
    return [
      outcome('ok', 'Success', 200, [
        ...k.inbound,
        exists('user'),
        step('Delete it', 'Removed. Their cart and orders stay.',
          db('users', 'findByIdAndDelete(id)', 'deleted')),
        k.reply(200, 'Empty 200', 'Empty body.'),
      ]),
      outcome('not-found', 'No such user', 404, [
        ...k.inbound,
        exists('null'),
        k.reply(404, 'User not found', 'No user with that id.'),
      ]),
    ];
  },
);

/* ---- Auth ---------------------------------------------------------- */

endpoint(
  { id: 'login', name: 'Log in', route: 'POST /auth/login', module: 'auth', guarded: false,
    ctrl: 'AuthController.login()', dto: 'Valid email, non-empty password.' },
  (k) => {
    const fetchUser = (found: boolean) =>
      step(
        'Auth asks Users directly',
        'A direct call, not the event bus.',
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
          'Password matches. Token signed, valid 1 hour.',
          [],
          'auth',
        ),
        k.reply(201, 'The token goes back', '{ access_token }, sent later as a Bearer header.'),
      ]),
      outcome('wrong-password', 'Wrong password', 401, [
        ...k.inbound,
        fetchUser(true),
        step('Password check fails', 'Hash does not match.', [], 'auth'),
        k.reply(401, 'Invalid credentials', 'No token signed.'),
      ]),
      outcome('unknown-email', 'Unknown email', 404, [
        ...k.inbound,
        fetchUser(false),
        k.reply(404, '404, not 401', 'Users throws NotFound. Password never checked.'),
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
      k.reply(200, 'request.user goes back', 'The decoded token. No database call.'),
    ]),
    k.noToken(),
  ],
);

/* ---- Products ------------------------------------------------------ */

const adminCheck = (text: string) => step('Admins only', text, [], 'products');

endpoint(
  { id: 'create-product', name: 'Create a product', route: 'POST /products', module: 'products', guarded: true,
    ctrl: 'ProductsController.create()',
    dto: 'Name, description, image, price, positive stock.' },
  (k) => [
    outcome('ok', 'Success (admin)', 201, [
      ...k.inbound,
      adminCheck('Role is "admin": continue.'),
      step('Insert the product', 'A new document is saved.', db('products', 'save()', 'product')),
      k.reply(201, 'The product goes back', 'With its new _id.'),
    ]),
    outcome('not-admin', 'Not an admin', 401, [
      ...k.inbound,
      adminCheck('Valid token, but role is "user".'),
      k.reply(401, '401, not 403', 'A plain role check. Database untouched.'),
    ]),
    k.noToken(),
  ],
);

endpoint(
  { id: 'list-products', name: 'List products', route: 'GET /products', module: 'products', guarded: false,
    ctrl: 'ProductsController.findAll()',
    entry: 'Public. Page ≥ 1, limit 1–100.' },
  (k) => [
    outcome('ok', 'Success', 200, [
      ...k.inbound,
      step(
        'Page and count together',
        'Both queries run in parallel.',
        [
          [pkt('db:products', 'find().skip().limit()', 'db'), pkt('db:products', 'countDocuments()', 'db')],
          [pkt('~db:products', 'products[]', 'db'), pkt('~db:products', 'total', 'db')],
        ],
      ),
      k.reply(200, 'Products plus pagination', 'One page, plus total pages and next/previous flags.'),
    ]),
  ],
);

endpoint(
  { id: 'count-products', name: 'Count products', route: 'GET /products/count', module: 'products', guarded: false,
    ctrl: 'ProductsController.getProductCount()',
    entry: 'Public. Declared before :id, so "count" matches here.' },
  (k) => [
    outcome('ok', 'Success', 200, [
      ...k.inbound,
      step('Count the documents', 'countDocuments() on products.', db('products', 'countDocuments()', '17')),
      k.reply(200, 'A bare number', 'Just the number.'),
    ]),
  ],
);

endpoint(
  { id: 'get-product', name: 'Get a product', route: 'GET /products/{id}', module: 'products', guarded: false,
    ctrl: 'ProductsController.findById()',
    entry: 'Public. No ObjectId check here.' },
  (k) => {
    const lookup = (result: string) =>
      step('Find by id', 'findById(id) on products.', db('products', 'findById(id)', result));
    return [
      outcome('ok', 'Success', 200, [
        ...k.inbound,
        lookup('product'),
        k.reply(200, 'The product goes back', 'Includes current stock.'),
      ]),
      outcome('not-found', 'No such product', 404, [
        ...k.inbound,
        lookup('null'),
        k.reply(404, 'Product not found', 'No product with that id.'),
      ]),
      outcome('bad-id', 'Malformed id', 500, [
        ...k.inbound,
        step('The id cannot be cast', '"abc" is not an ObjectId: CastError.', [], 'products'),
        k.reply(500, '500, not 400', 'Uncaught, so Nest answers 500.'),
      ]),
    ];
  },
);

endpoint(
  { id: 'update-product', name: 'Update a product', route: 'PUT /products/{id}', module: 'products', guarded: true,
    ctrl: 'ProductsController.update()',
    dto: 'Every field required: send the whole product.' },
  (k) => {
    const checks = (text: string) => step('Valid id, and admin?', text, [], 'products');
    const passed = checks('Valid id, role "admin".');
    return [
      outcome('ok', 'Success (admin)', 200, [
        ...k.inbound,
        passed,
        step('Find and update', 'Written and returned in one call.',
          db('products', 'findByIdAndUpdate()', 'updated product')),
        k.reply(200, 'The updated product', 'Carts keep their old copied price.'),
      ]),
      outcome('not-admin', 'Not an admin', 401, [
        ...k.inbound,
        checks('Valid id, but role is "user".'),
        k.reply(401, 'Not authorized', 'Stopped by the role check. Database untouched.'),
      ]),
    ];
  },
);

endpoint(
  { id: 'delete-product', name: 'Delete a product', route: 'DELETE /products/{id}', module: 'products', guarded: true,
    ctrl: 'ProductsController.delete()',
    entry: 'No body. Checks the ObjectId first.' },
  (k) => {
    const exists = (text: string, result: string) => step('Exists, then admin?', text, db('products', 'findById(id)', result));
    return [
      outcome('ok', 'Success (admin)', 200, [
        ...k.inbound,
        exists('Product exists; role is "admin".', 'product'),
        step('Delete it', 'Looked up again, then deleted.',
          [...db('products', 'findById(id)', 'product'), ...db('products', 'findByIdAndDelete(id)', 'deleted')]),
        k.reply(200, 'Empty 200', 'Empty body.'),
      ]),
      outcome('not-admin', 'Not an admin', 401, [
        ...k.inbound,
        exists('Product exists, but role is "user".', 'product'),
        k.reply(401, 'Not authorized', 'Nothing deleted.'),
      ]),
      outcome('not-found', 'No such product', 404, [
        ...k.inbound,
        exists('Not found, before any role check.', 'null'),
        k.reply(404, 'Product not found', 'So anyone can tell if a product exists.'),
      ]),
    ];
  },
);

/* ---- Cart ---------------------------------------------------------- */

/** CartsService.getUserCart(): resolve the user over the bus, then read the cart. */
const findCart = (found = 'cart') =>
  step("Find the user's cart", 'Users turns the email into an _id; then load the cart.',
    [...ask('carts', 'users', 'user.lookup', 'findOne({ email })', 'user'), ...db('carts', 'findOne({ userId })', found)]);

const productLookup = (text: string, result: string) =>
  step('Carts asks Products', text, ask('carts', 'products', 'product.lookup', 'findById(productId)', result));

endpoint(
  { id: 'add-to-cart', name: 'Add to cart', route: 'POST /cart/items', module: 'carts', guarded: true,
    ctrl: 'CartsController.addItem()', dto: 'A productId and a quantity above 0.' },
  (k) => {
    const LOOKUP = 'Over the event bus, not a direct import.';
    return [
      outcome('ok', 'Success', 201, [
        ...k.inbound,
        productLookup(LOOKUP, 'product'),
        { ...findCart(), title: 'Stock ok, find the cart', text: 'Stock 25 ≥ 2. Now load the cart.' },
        step('Add the item, save', 'Line added, total recalculated, saved.',
          db('carts', 'save()', 'cart')),
        k.reply(201, 'The updated cart', 'Each line keeps its price from when it was added.'),
      ]),
      outcome('no-stock', 'Not enough stock', 400, [
        ...k.inbound,
        productLookup(LOOKUP, 'product (stock 1)'),
        k.reply(400, 'Insufficient stock', 'Stock 1, quantity 2. Cart never loaded.'),
      ]),
      outcome('no-product', 'Product not found', 404, [
        ...k.inbound,
        productLookup(LOOKUP, 'null'),
        k.reply(404, 'Product not found', 'Products answered null.'),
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
      k.reply(200, 'The cart goes back', 'Items and the total.'),
    ]),
    outcome('first-visit', 'First visit', 200, [
      ...k.inbound,
      findCart('null'),
      step('Create an empty cart', 'No cart yet: create an empty one.', db('carts', 'save()', 'new cart')),
      k.reply(200, 'Never a 404 here', 'A missing cart is created, not a 404.'),
    ]),
  ],
);

endpoint(
  { id: 'update-cart-item', name: 'Change a quantity', route: 'PATCH /cart/items/{productId}', module: 'carts', guarded: true,
    ctrl: 'CartsController.updateItemQuantity()', dto: 'Quantity of at least 1.' },
  (k) => [
    outcome('ok', 'Success', 200, [
      ...k.inbound,
      findCart(),
      productLookup('In the cart. Check current stock over the bus.', 'product'),
      step('Set quantity, save', 'Enough stock. Total recalculated, saved.',
        db('carts', 'save()', 'cart')),
      k.reply(200, 'The updated cart', 'Unit price unchanged.'),
    ]),
    outcome('not-in-cart', 'Not in the cart', 404, [
      ...k.inbound,
      findCart(),
      k.reply(404, 'Not found in cart', 'No line for that product. Products never asked.'),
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
      step('Remove the line, save', 'Line removed, total recalculated, saved.',
        db('carts', 'save()', 'cart')),
      k.reply(200, 'The updated cart', 'The cart stays, even when empty.'),
    ]),
    outcome('not-in-cart', 'Not in the cart', 404, [
      ...k.inbound,
      findCart(),
      k.reply(404, 'Not found in cart', 'No line for that product.'),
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
      step('Empty it, save', 'Emptied, not deleted.', db('carts', 'save()', 'empty cart')),
      k.reply(200, 'The empty cart', 'Placing an order reuses this.'),
    ]),
    k.noToken(),
  ],
);

/* ---- Orders -------------------------------------------------------- */

endpoint(
  { id: 'place-order', name: 'Place an order', route: 'POST /orders', module: 'orders', guarded: true,
    ctrl: 'OrdersController.createOrder()',
    dto: 'Full shipping address required.' },
  (k) => {
    const askBoth = step(
      'Ask for cart and user',
      'Both asked at once over the bus. Users replies first.',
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
    const CART = 'Carts gets the _id from Users, then replies with the items.';
    const stock = (text: string, result: string) =>
      step('Validate stock', text, ask('orders', 'products', 'stock.validation', 'findById() per line', result));
    const upToCart = [...k.inbound, askBoth];
    return [
      outcome('ok', 'Success', 201, [
        ...upToCart,
        cartReply(CART, 'cart'),
        stock('One request for every line. All in stock.', 'all in stock'),
        step(
          'Save order, clear cart',
          'Pending order saved, then the cart is cleared.',
          [
            ...db('orders', 'save()', 'order'),
            [ev('orders', 'carts', 'cart.clear.request')],
            ...db('carts', 'save({ items: [] })', 'empty cart'),
            [ev('carts', 'orders', 'cart.clear.response')],
          ],
        ),
        step(
          'Announce, then 201',
          'order.created fires; stock drops in the background.',
          [
            [ev('orders', 'products', 'order.created')],
            [k.res(201), pkt('db:products', 'save(stock − qty)', 'db')],
          ],
        ),
      ]),
      outcome('empty-cart', 'Cart is empty', 400, [
        ...upToCart,
        cartReply('Carts replies with no items.', 'empty cart'),
        k.reply(400, 'Cart is empty', 'No stock check, no order written.'),
      ]),
      outcome('no-stock', 'Out of stock', 400, [
        ...upToCart,
        cartReply(CART, 'cart'),
        stock('A line asks for more than is in stock.', 'stock too low'),
        k.reply(400, 'Stock validation failed', 'No order saved, cart untouched.'),
      ]),
    ];
  },
);

endpoint(
  { id: 'my-orders', name: 'List my orders', route: 'GET /orders', module: 'orders', guarded: true,
    ctrl: 'OrdersController.getUserOrders()',
    entry: 'No body. Page ≥ 1, limit 1–50.' },
  (k) => [
    outcome('ok', 'Success', 200, [
      ...k.inbound,
      step('Resolve the user', 'Users turns the email into an _id.',
        ask('orders', 'users', 'user.lookup', 'findOne({ email })', 'user')),
      step(
        'Page and count together',
        'Newest first; both queries in parallel.',
        [
          [pkt('db:orders', 'find({ userId })', 'db'), pkt('db:orders', 'countDocuments()', 'db')],
          [pkt('~db:orders', 'orders[]', 'db'), pkt('~db:orders', 'total', 'db')],
        ],
      ),
      k.reply(200, 'Your orders, paginated', 'Only yours: the filter comes from the token.'),
    ]),
    k.noToken(),
  ],
);

endpoint(
  { id: 'get-order', name: 'Get one order', route: 'GET /orders/{id}', module: 'orders', guarded: true,
    ctrl: 'OrdersController.getOrderById()',
    entry: 'No body. Checks the ObjectId first.' },
  (k) => {
    const load = (result: string) =>
      step('Load the order', 'Loaded before checking whose it is.', db('orders', 'findById(id)', result));
    const whose = (text: string) =>
      step('Is it yours?', text, ask('orders', 'users', 'user.lookup', 'findOne({ email })', 'user'));
    return [
      outcome('ok', 'Success', 200, [
        ...k.inbound,
        load('order'),
        whose('Your _id matches order.userId.'),
        k.reply(200, 'The order goes back', 'Exactly as placed.'),
      ]),
      outcome('not-yours', "Someone else's order", 404, [
        ...k.inbound,
        load('order'),
        whose('Your _id does not match the order.'),
        k.reply(404, '404, not 403', 'Hides that the order exists.'),
      ]),
      outcome('not-found', 'No such order', 404, [
        ...k.inbound,
        load('null'),
        k.reply(404, 'Order not found', 'No order with that id. Users never asked.'),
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
      k.reply(200, 'A plain-text greeting', 'A plain string. Nothing else involved.'),
    ]),
  ],
);

export { flows };
export const DEFAULT_FLOW = 'place-order';
