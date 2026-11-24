/*
 * Scenario data for the request-flow visualizer.
 *
 * Every scenario is one API operation. Each of its variants (success, and the
 * interesting ways it can fail) is a list of steps; each step has a caption
 * and "beats" - groups of packets that travel across the diagram together.
 *
 * A packet's route is a list of diagram edges:
 *   c-g                client -> AuthGuard
 *   g-p                AuthGuard -> ValidationPipe
 *   c-p                client -> ValidationPipe (public routes skip the guard)
 *   p-<module>         ValidationPipe -> module, through the router
 *   auth-users         AuthService -> UsersService, a direct injected call
 *   bus:<from>><to>    event sent over the in-process event bus
 *   db:<module>        module -> its MongoDB collection
 * A leading "~" travels the edge backwards.
 *
 * Packet kinds: req (request / call), res (response / return), evt (event),
 * db (MongoDB query or result), err (error).
 */
// Types for this data live in src/lib/scenarios.ts.

const STATUS_TEXT = {
  200: 'OK',
  201: 'Created',
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  409: 'Conflict',
  500: 'Internal Server Error',
};
const statusText = (status) => `${status} ${STATUS_TEXT[status] || ''}`.trim();

const pkt = (route, label, kind) => ({
  route: [].concat(route),
  label,
  kind,
});
const step = (title, text, beats = [], extra = {}) => ({
  title,
  text,
  beats,
  ...extra,
});

/** Query to a module's collection, then the result coming back. */
const dbTrip = (module, query, result) => [
  [pkt(`db:${module}`, query, 'db')],
  [pkt(`~db:${module}`, result, 'db')],
];
const bus = (from, to, event) => pkt(`bus:${from}>${to}`, event, 'evt');

/** The way back out to the client, retracing the way in. */
const wayBack = (module, guarded) => [
  `~p-${module}`,
  ...(guarded ? ['~g-p', '~c-g'] : ['~c-p']),
];

const GUARD_TEXT =
  'The route is protected with @UseGuards(AuthGuard). The guard reads "Authorization: Bearer <jwt>", checks signature and expiry with JwtService.verifyAsync(), and puts the payload { sub: email, role } on request.user.';

/** Steps that carry the request from the client to the module's controller. */
function inbound(sc) {
  const label = `${sc.method} ${sc.path}`;
  const [handlerTitle, handlerText] = sc.handler;
  const steps = [];

  if (sc.guarded) {
    steps.push(
      step('AuthGuard verifies the JWT', GUARD_TEXT, [
        [pkt('c-g', label, 'req')],
      ]),
    );
    if (sc.pipeText) {
      steps.push(
        step('ValidationPipe checks the body', sc.pipeText, [
          [pkt('g-p', label, 'req')],
        ]),
      );
      steps.push(
        step(handlerTitle, handlerText, [
          [pkt(`p-${sc.module}`, label, 'req')],
        ]),
      );
    } else {
      steps.push(
        step(
          handlerTitle,
          `There is no body to validate on this ${sc.method}, so the request passes straight on. ${handlerText}`,
          [[pkt(['g-p', `p-${sc.module}`], label, 'req')]],
        ),
      );
    }
    return steps;
  }

  if (sc.pipeText) {
    steps.push(
      step(
        'Public route — the guard is skipped',
        `${label} has no @UseGuards, so the request goes straight to the global ValidationPipe. ${sc.pipeText}`,
        [[pkt('c-p', label, 'req')]],
      ),
    );
    steps.push(
      step(handlerTitle, handlerText, [[pkt(`p-${sc.module}`, label, 'req')]]),
    );
  } else {
    steps.push(
      step(
        'Public route — the guard is skipped',
        `${label} has no @UseGuards and no body to validate. ${handlerText}`,
        [[pkt(['c-p', `p-${sc.module}`], label, 'req')]],
      ),
    );
  }
  return steps;
}

/** The final step: the response travelling back to the client. */
function reply(sc, status, title, text) {
  return step(
    title,
    text,
    [
      [
        pkt(
          wayBack(sc.module, sc.guarded),
          statusText(status),
          status < 400 ? 'res' : 'err',
        ),
      ],
    ],
    { respond: true },
  );
}

/** The request never gets past the AuthGuard. */
function guardRejectSteps(sc) {
  const label = `${sc.method} ${sc.path}`;
  return [
    step(
      'AuthGuard looks for a token',
      'The route is protected with @UseGuards(AuthGuard). The guard reads the Authorization header and expects "Bearer <jwt>".',
      [[pkt('c-g', label, 'req')]],
    ),
    step(
      'Rejected at the door',
      'The token is missing, or JwtService.verifyAsync() fails (wrong signature, or older than 1 hour). The guard throws UnauthorizedException — the controller, the services and MongoDB are never reached.',
      [[pkt('~c-g', statusText(401), 'err')]],
      { respond: true },
    ),
  ];
}

const noTokenVariant = (sc) => ({
  id: 'no-token',
  label: 'No / invalid token',
  status: 401,
  steps: guardRejectSteps(sc),
});

/** The ValidationPipe turns the request away before any controller runs. */
function pipeRejectSteps(sc, text) {
  const label = `${sc.method} ${sc.path}`;
  const toPipe = sc.guarded
    ? [
        step('AuthGuard verifies the JWT', GUARD_TEXT, [
          [pkt('c-g', label, 'req')],
        ]),
        step('ValidationPipe checks the body', sc.pipeText || '', [
          [pkt('g-p', label, 'req')],
        ]),
      ]
    : [
        step(
          'Public route — the guard is skipped',
          `${label} has no @UseGuards, so the request goes straight to the global ValidationPipe.`,
          [[pkt('c-p', label, 'req')]],
        ),
      ];
  return [
    ...toPipe,
    step(
      'ValidationPipe rejects the body',
      text,
      [[pkt(sc.guarded ? ['~g-p', '~c-g'] : ['~c-p'], statusText(400), 'err')]],
      { respond: true },
    ),
  ];
}

/* ------------------------------------------------------------------ */
/* Scenarios                                                           */
/* ------------------------------------------------------------------ */

const scenarios = [];
/** `build` receives the scenario so variants can reuse inbound()/reply(). */
function define(sc, build) {
  sc.variants = build(sc);
  scenarios.push(sc);
}

/* ---- Users -------------------------------------------------------- */

define(
  {
    id: 'register',
    group: 'Users',
    name: 'Register a user',
    method: 'POST',
    path: '/users',
    module: 'users',
    guarded: false,
    summary:
      'Creates an account. The route is public, and the password is hashed before anything is stored.',
    pipeText:
      'CreateUserDto is checked: name 3–20 characters, a valid email, a strong password. Unknown fields are stripped (whitelist: true).',
    handler: [
      'UsersController.create()',
      'The router matches POST /users and calls UsersController.create(), which hands the DTO to UsersService.create().',
    ],
  },
  (sc) => {
    const duplicateCheck = (result) =>
      step(
        'Is the email already taken?',
        'Before creating anything, UsersService looks for an existing user with the same email.',
        dbTrip('users', 'findOne({ email })', result),
      );
    return [
      {
        id: 'ok',
        label: 'Success',
        status: 201,
        steps: [
          ...inbound(sc),
          duplicateCheck('null'),
          step(
            'Hash the password',
            'bcrypt.hash(password, 12) runs inside UsersService. Only the hash is ever written to the database.',
            [],
            { focus: 'users' },
          ),
          step(
            'Save the user',
            'A new document is inserted into the users collection. role defaults to "user" when none is sent.',
            dbTrip('users', 'insert user', 'saved user'),
          ),
          reply(
            sc,
            201,
            'The new user goes back — without the password',
            'UsersService strips the password field from the saved document before returning it.',
          ),
        ],
      },
      {
        id: 'taken',
        label: 'Email already taken',
        status: 409,
        steps: [
          ...inbound(sc),
          duplicateCheck('existing user'),
          reply(
            sc,
            409,
            'Conflict',
            'A user with that email exists, so UsersService throws ConflictException. Nothing is hashed or saved.',
          ),
        ],
      },
      {
        id: 'invalid',
        label: 'Invalid body',
        status: 400,
        steps: pipeRejectSteps(
          sc,
          'The body does not satisfy CreateUserDto (here: a weak password). The pipe throws BadRequestException listing every failed rule — UsersController never runs.',
        ),
      },
    ];
  },
);

define(
  {
    id: 'list-users',
    group: 'Users',
    name: 'List users',
    method: 'GET',
    path: '/users',
    module: 'users',
    guarded: false,
    summary:
      'A public, paginated read of every account. Passwords are left out of the query itself.',
    handler: [
      'UsersController.findAll()',
      'The router calls UsersController.findAll(), which clamps page to ≥ 1 and limit to 1–100.',
    ],
  },
  (sc) => [
    {
      id: 'ok',
      label: 'Success',
      status: 200,
      steps: [
        ...inbound(sc),
        step(
          'Two queries at once',
          'UsersService.findAll() runs the page query — with select("-password"), so hashes never leave MongoDB — and the total count in parallel with Promise.all.',
          [
            [
              pkt('db:users', 'find().skip().limit()', 'db'),
              pkt('db:users', 'countDocuments()', 'db'),
            ],
            [
              pkt('~db:users', 'users[]', 'db'),
              pkt('~db:users', 'total', 'db'),
            ],
          ],
        ),
        reply(
          sc,
          200,
          'Users and pagination go back',
          'The service works out totalPages, hasNextPage and hasPreviousPage from the count and returns them next to the page of users.',
        ),
      ],
    },
  ],
);

define(
  {
    id: 'count-users',
    group: 'Users',
    name: 'Count users',
    method: 'GET',
    path: '/users/count',
    module: 'users',
    guarded: false,
    summary: 'The smallest database read in the API: one count, one number.',
    handler: [
      'UsersController.getUserCount()',
      'The router calls UsersController.getUserCount(). This route is declared before /users/:id, so "count" is not mistaken for an id.',
    ],
  },
  (sc) => [
    {
      id: 'ok',
      label: 'Success',
      status: 200,
      steps: [
        ...inbound(sc),
        step(
          'Count the documents',
          'UsersService.getUserCount() asks MongoDB how many documents the users collection holds.',
          dbTrip('users', 'countDocuments()', '42'),
        ),
        reply(
          sc,
          200,
          'Just the number goes back',
          'The response body is the bare number — no wrapper object.',
        ),
      ],
    },
  ],
);

define(
  {
    id: 'user-by-email',
    group: 'Users',
    name: 'Get user by email',
    method: 'GET',
    path: '/users/email/{email}',
    module: 'users',
    guarded: false,
    summary: 'Looks one account up by its email address.',
    handler: [
      'UsersController.findByEmail()',
      'The router takes the email from the path and calls UsersService.findByEmail().',
    ],
  },
  (sc) => {
    const lookup = (result) =>
      step(
        'Find the user',
        'UsersService queries by email and leaves the password out with select("-password").',
        dbTrip('users', 'findOne({ email })', result),
      );
    return [
      {
        id: 'ok',
        label: 'Success',
        status: 200,
        steps: [
          ...inbound(sc),
          lookup('user'),
          reply(
            sc,
            200,
            'The user goes back',
            'Name, email and role — never the password hash.',
          ),
        ],
      },
      {
        id: 'not-found',
        label: 'Unknown email',
        status: 404,
        steps: [
          ...inbound(sc),
          lookup('null'),
          reply(
            sc,
            404,
            'User not found',
            'Nothing matched, so UsersService throws NotFoundException.',
          ),
        ],
      },
    ];
  },
);

define(
  {
    id: 'user-by-id',
    group: 'Users',
    name: 'Get user by id',
    method: 'GET',
    path: '/users/{id}',
    module: 'users',
    guarded: false,
    summary:
      'Looks one account up by its _id. The id is checked before the database is asked.',
    handler: [
      'UsersController.findById()',
      'The controller first checks that the id is a valid MongoDB ObjectId, then calls UsersService.findById().',
    ],
  },
  (sc) => {
    const lookup = (result) =>
      step(
        'Find the user',
        'UsersService loads the document by _id, without its password.',
        dbTrip('users', 'findById(id)', result),
      );
    return [
      {
        id: 'ok',
        label: 'Success',
        status: 200,
        steps: [
          ...inbound(sc),
          lookup('user'),
          reply(
            sc,
            200,
            'The user goes back',
            'Name, email and role — never the password hash.',
          ),
        ],
      },
      {
        id: 'bad-id',
        label: 'Malformed id',
        status: 400,
        steps: [
          ...inbound(sc),
          reply(
            sc,
            400,
            'Invalid user ID format',
            'Types.ObjectId.isValid(id) is false, so the controller throws BadRequestException. The service and MongoDB are never called.',
          ),
        ],
      },
      {
        id: 'not-found',
        label: 'No such user',
        status: 404,
        steps: [
          ...inbound(sc),
          lookup('null'),
          reply(
            sc,
            404,
            'User not found',
            'The id is well-formed but nothing has it, so UsersService throws NotFoundException.',
          ),
        ],
      },
    ];
  },
);

define(
  {
    id: 'update-user',
    group: 'Users',
    name: 'Update a user',
    method: 'PUT',
    path: '/users/{id}',
    module: 'users',
    guarded: false,
    summary:
      'Changes an account. The service re-checks that the user exists and that a new email is not already taken.',
    pipeText:
      'UpdateUserDto is checked: every field is optional, but a field that is sent must pass the same rules as on registration.',
    handler: [
      'UsersController.update()',
      'The controller checks that the id is a valid ObjectId, then calls UsersService.update().',
    ],
  },
  (sc) => {
    const exists = (result) =>
      step(
        'Does the user exist?',
        'UsersService loads the current document first — it needs the old email to tell whether the email is changing.',
        dbTrip('users', 'findById(id)', result),
      );
    const emailFree = (result) =>
      step(
        'Is the new email free?',
        'The email is changing, so the service looks for a different user (_id ≠ this one) who already has it.',
        dbTrip('users', 'findOne({ email, _id ≠ id })', result),
      );
    return [
      {
        id: 'ok',
        label: 'Success',
        status: 200,
        steps: [
          ...inbound(sc),
          exists('user'),
          emailFree('null'),
          step(
            'Write the changes',
            'findByIdAndUpdate(id, changes, { new: true }) saves and returns the updated document without the password. Had a new password been sent, it would be hashed with bcrypt first.',
            dbTrip('users', 'findByIdAndUpdate()', 'updated user'),
          ),
          reply(
            sc,
            200,
            'The updated user goes back',
            'The response is the document as it now is in MongoDB.',
          ),
        ],
      },
      {
        id: 'taken',
        label: 'Email already taken',
        status: 409,
        steps: [
          ...inbound(sc),
          exists('user'),
          emailFree('another user'),
          reply(
            sc,
            409,
            'Conflict',
            'Someone else has that email, so UsersService throws ConflictException. Nothing is written.',
          ),
        ],
      },
      {
        id: 'not-found',
        label: 'No such user',
        status: 404,
        steps: [
          ...inbound(sc),
          exists('null'),
          reply(
            sc,
            404,
            'User not found',
            'There is nothing to update, so UsersService throws NotFoundException.',
          ),
        ],
      },
    ];
  },
);

define(
  {
    id: 'delete-user',
    group: 'Users',
    name: 'Delete a user',
    method: 'DELETE',
    path: '/users/{id}',
    module: 'users',
    guarded: false,
    summary: 'Removes an account, after checking that it exists.',
    handler: [
      'UsersController.remove()',
      'The controller checks that the id is a valid ObjectId, then calls UsersService.delete().',
    ],
  },
  (sc) => {
    const exists = (result) =>
      step(
        'Does the user exist?',
        'UsersService looks the user up first, so it can answer 404 instead of silently deleting nothing.',
        dbTrip('users', 'findById(id)', result),
      );
    return [
      {
        id: 'ok',
        label: 'Success',
        status: 200,
        steps: [
          ...inbound(sc),
          exists('user'),
          step(
            'Delete it',
            'The document is removed from the users collection. The user’s cart and orders live in other collections and are left as they are.',
            dbTrip('users', 'findByIdAndDelete(id)', 'ok'),
          ),
          reply(
            sc,
            200,
            'An empty 200 goes back',
            'The service returns nothing, so the response has no body.',
          ),
        ],
      },
      {
        id: 'not-found',
        label: 'No such user',
        status: 404,
        steps: [
          ...inbound(sc),
          exists('null'),
          reply(
            sc,
            404,
            'User not found',
            'Nothing has that id, so UsersService throws NotFoundException.',
          ),
        ],
      },
    ];
  },
);

/* ---- Auth --------------------------------------------------------- */

define(
  {
    id: 'login',
    group: 'Auth',
    name: 'Log in',
    method: 'POST',
    path: '/auth/login',
    module: 'auth',
    guarded: false,
    summary:
      'Exchanges email + password for a JWT. Auth talks to Users with a direct injected call, not an event.',
    pipeText: 'LoginDto is checked: a valid email and a non-empty password.',
    handler: [
      'AuthController.login()',
      'The router matches POST /auth/login and calls AuthService.signIn(email, password).',
    ],
  },
  (sc) => {
    const fetchUser = step(
      'Auth asks Users for the account',
      'AuthModule imports UsersModule, so this is a plain method call — UsersService.findByEmailWithId(email). It is the one place modules call each other directly instead of using the event bus.',
      [
        [pkt('auth-users', 'findByEmailWithId()', 'req')],
        ...dbTrip('users', 'findOne({ email })', 'user + hash'),
        [pkt('~auth-users', 'user', 'res')],
      ],
    );
    return [
      {
        id: 'ok',
        label: 'Success',
        status: 201,
        steps: [
          ...inbound(sc),
          fetchUser,
          step(
            'Check the password',
            'bcrypt.compare(password, user.password) tests the submitted password against the stored hash.',
            [],
            { focus: 'auth' },
          ),
          step(
            'Sign a JWT',
            'JwtService signs { sub: email, role } with JWT_SECRET. The token is valid for 1 hour.',
            [],
            { focus: 'auth' },
          ),
          reply(
            sc,
            201,
            'The token goes back to the client',
            'The client keeps access_token and sends it as "Authorization: Bearer <token>" on protected routes. (Nest answers a POST with 201 unless told otherwise.)',
          ),
        ],
      },
      {
        id: 'wrong-password',
        label: 'Wrong password',
        status: 401,
        steps: [
          ...inbound(sc),
          fetchUser,
          step(
            'Check the password',
            'bcrypt.compare() returns false — the password does not match the stored hash.',
            [],
            { focus: 'auth' },
          ),
          reply(
            sc,
            401,
            'Invalid credentials',
            'AuthService throws UnauthorizedException. No token is signed.',
          ),
        ],
      },
      {
        id: 'unknown-email',
        label: 'Unknown email',
        status: 404,
        steps: [
          ...inbound(sc),
          step(
            'Auth asks Users for the account',
            'UsersService.findByEmailWithId(email) finds nothing and throws NotFoundException, which travels back up through AuthService.',
            [
              [pkt('auth-users', 'findByEmailWithId()', 'req')],
              ...dbTrip('users', 'findOne({ email })', 'null'),
              [pkt('~auth-users', 'NotFoundException', 'err')],
            ],
          ),
          reply(
            sc,
            404,
            'User not found',
            'Nobody catches the exception, so Nest turns it into a 404 response. The password is never compared.',
          ),
        ],
      },
    ];
  },
);

define(
  {
    id: 'profile',
    group: 'Auth',
    name: 'Get my profile',
    method: 'GET',
    path: '/auth/profile',
    module: 'auth',
    guarded: true,
    summary:
      'The simplest protected route: everything it returns comes out of the token itself.',
    handler: [
      'AuthController.profile()',
      'The router calls AuthController.profile().',
    ],
  },
  (sc) => [
    {
      id: 'ok',
      label: 'Success',
      status: 200,
      steps: [
        ...inbound(sc),
        step(
          'Return request.user',
          'No database call at all: the profile is simply the payload the guard decoded from the token a moment ago.',
          [],
          { focus: 'auth' },
        ),
        reply(
          sc,
          200,
          'The token payload goes back',
          'sub is the email, role decides what the user may do, iat / exp are when the token was issued and when it expires.',
        ),
      ],
    },
    noTokenVariant(sc),
  ],
);

/* ---- Products ----------------------------------------------------- */

define(
  {
    id: 'create-product',
    group: 'Products',
    name: 'Create a product',
    method: 'POST',
    path: '/products',
    module: 'products',
    guarded: true,
    summary:
      'Admin-only. The guard proves who you are; the controller then checks the role inside the token.',
    pipeText:
      'CreateProductDto is checked: name, description and image are non-empty strings, price is a number, stock is a positive number.',
    handler: [
      'ProductsController.create()',
      'The router matches POST /products and calls ProductsController.create().',
    ],
  },
  (sc) => [
    {
      id: 'ok',
      label: 'Success (admin)',
      status: 201,
      steps: [
        ...inbound(sc),
        step(
          'Admins only',
          'The controller reads request.user.role — put there by the guard — and carries on only because it is "admin".',
          [],
          { focus: 'products' },
        ),
        step(
          'Insert the product',
          'ProductsService.create() saves a new document in the products collection.',
          dbTrip('products', 'insert product', 'saved product'),
        ),
        reply(
          sc,
          201,
          'The saved product goes back',
          'The response includes the generated _id, which carts and orders refer to from now on.',
        ),
      ],
    },
    {
      id: 'not-admin',
      label: 'Logged in, not admin',
      status: 401,
      steps: [
        ...inbound(sc),
        step(
          'Admins only',
          'The token is valid, but request.user.role is "user". The controller throws UnauthorizedException before the service is called.',
          [],
          { focus: 'products' },
        ),
        reply(
          sc,
          401,
          'Not authorized',
          'The request passed the guard and the pipe, and was stopped by the role check in the controller. MongoDB is never touched.',
        ),
      ],
    },
    noTokenVariant(sc),
  ],
);

define(
  {
    id: 'list-products',
    group: 'Products',
    name: 'List products',
    method: 'GET',
    path: '/products',
    module: 'products',
    guarded: false,
    summary:
      'A public, paginated read. The page and the total count are fetched at the same time.',
    handler: [
      'ProductsController.findAll()',
      'The router calls ProductsController.findAll(), which clamps page to ≥ 1 and limit to 1–100.',
    ],
  },
  (sc) => [
    {
      id: 'ok',
      label: 'Success',
      status: 200,
      steps: [
        ...inbound(sc),
        step(
          'Two queries at once',
          'ProductsService.findAll() runs the page query and the total count in parallel with Promise.all, so the wait is one round trip instead of two.',
          [
            [
              pkt('db:products', 'find().skip().limit()', 'db'),
              pkt('db:products', 'countDocuments()', 'db'),
            ],
            [
              pkt('~db:products', 'products[]', 'db'),
              pkt('~db:products', 'total', 'db'),
            ],
          ],
        ),
        reply(
          sc,
          200,
          'Products and pagination go back',
          'The service works out totalPages, hasNextPage and hasPreviousPage from the count and returns them next to the page of products.',
        ),
      ],
    },
  ],
);

define(
  {
    id: 'count-products',
    group: 'Products',
    name: 'Count products',
    method: 'GET',
    path: '/products/count',
    module: 'products',
    guarded: false,
    summary: 'How many products the catalogue holds — one count, one number.',
    handler: [
      'ProductsController.getProductCount()',
      'The router calls ProductsController.getProductCount(). This route is declared before /products/:id, so "count" is not mistaken for an id.',
    ],
  },
  (sc) => [
    {
      id: 'ok',
      label: 'Success',
      status: 200,
      steps: [
        ...inbound(sc),
        step(
          'Count the documents',
          'ProductsService.getProductCount() asks MongoDB how many documents the products collection holds.',
          dbTrip('products', 'countDocuments()', '17'),
        ),
        reply(
          sc,
          200,
          'Just the number goes back',
          'The response body is the bare number — no wrapper object.',
        ),
      ],
    },
  ],
);

define(
  {
    id: 'get-product',
    group: 'Products',
    name: 'Get a product',
    method: 'GET',
    path: '/products/{id}',
    module: 'products',
    guarded: false,
    summary: 'A public read of one product by its _id.',
    handler: [
      'ProductsController.findById()',
      'The router takes the id from the path and calls ProductsService.findById().',
    ],
  },
  (sc) => {
    const lookup = (result) =>
      step(
        'Find the product',
        'ProductsService loads the document by _id from the products collection.',
        dbTrip('products', 'findById(id)', result),
      );
    return [
      {
        id: 'ok',
        label: 'Success',
        status: 200,
        steps: [
          ...inbound(sc),
          lookup('product'),
          reply(
            sc,
            200,
            'The product goes back',
            'Including its current stock, which carts and orders check before they accept a quantity.',
          ),
        ],
      },
      {
        id: 'bad-id',
        label: 'Malformed id',
        status: 500,
        steps: [
          ...inbound(sc),
          step(
            'The id cannot be cast',
            'Unlike the users routes, this controller does not check the id first. Mongoose cannot turn "not-an-id" into an ObjectId and throws a CastError before any query is sent.',
            [],
            { focus: 'products' },
          ),
          reply(
            sc,
            500,
            'Internal server error',
            'Nothing catches the CastError, so Nest falls back to a generic 500 instead of a 400 or 404.',
          ),
        ],
      },
      {
        id: 'not-found',
        label: 'No such product',
        status: 404,
        steps: [
          ...inbound(sc),
          lookup('null'),
          reply(
            sc,
            404,
            'Product not found',
            'Nothing has that id, so ProductsService throws NotFoundException.',
          ),
        ],
      },
    ];
  },
);

define(
  {
    id: 'update-product',
    group: 'Products',
    name: 'Update a product',
    method: 'PUT',
    path: '/products/{id}',
    module: 'products',
    guarded: true,
    summary:
      'Admin-only. One database call both finds the product and writes the changes.',
    pipeText:
      'UpdateProductDto is checked. Its fields are not marked optional, so the whole product has to be sent — not only the fields that change.',
    handler: [
      'ProductsController.update()',
      'The router matches PUT /products/:id and calls ProductsController.update().',
    ],
  },
  (sc) => {
    const checks = (text) =>
      step('A valid id, and an admin?', text, [], { focus: 'products' });
    const passed = checks(
      'The controller checks that the id is a valid ObjectId, then that request.user.role is "admin". Both hold.',
    );
    return [
      {
        id: 'ok',
        label: 'Success (admin)',
        status: 200,
        steps: [
          ...inbound(sc),
          passed,
          step(
            'Find and update in one go',
            'findByIdAndUpdate(id, changes, { new: true }) writes the new values and hands back the updated document.',
            dbTrip('products', 'findByIdAndUpdate()', 'updated product'),
          ),
          reply(
            sc,
            200,
            'The updated product goes back',
            'Carts that already hold this product keep the name and price they copied when it was added.',
          ),
        ],
      },
      {
        id: 'not-admin',
        label: 'Logged in, not admin',
        status: 401,
        steps: [
          ...inbound(sc),
          checks(
            'The id is fine, but request.user.role is "user". The controller throws UnauthorizedException before the service is called.',
          ),
          reply(
            sc,
            401,
            'Not authorized',
            'The request passed the guard and the pipe, and was stopped by the role check. MongoDB is never touched.',
          ),
        ],
      },
      {
        id: 'not-found',
        label: 'No such product',
        status: 404,
        steps: [
          ...inbound(sc),
          passed,
          step(
            'Find and update in one go',
            'findByIdAndUpdate() matches nothing and returns null.',
            dbTrip('products', 'findByIdAndUpdate()', 'null'),
          ),
          reply(
            sc,
            404,
            'Product not found',
            'ProductsService turns the null into NotFoundException.',
          ),
        ],
      },
      noTokenVariant(sc),
    ];
  },
);

define(
  {
    id: 'delete-product',
    group: 'Products',
    name: 'Delete a product',
    method: 'DELETE',
    path: '/products/{id}',
    module: 'products',
    guarded: true,
    summary:
      'Admin-only. The controller looks the product up before it checks the role, so the order of the checks is worth watching.',
    handler: [
      'ProductsController.delete()',
      'The controller checks that the id is a valid ObjectId.',
    ],
  },
  (sc) => {
    const firstRead = (result) =>
      step(
        'Does the product exist?',
        'The controller itself calls ProductsService.findById() — before it has looked at who is asking.',
        dbTrip('products', 'findById(id)', result),
      );
    return [
      {
        id: 'ok',
        label: 'Success (admin)',
        status: 200,
        steps: [
          ...inbound(sc),
          firstRead('product'),
          step(
            'Admins only',
            'Now the controller reads request.user.role and carries on because it is "admin".',
            [],
            { focus: 'products' },
          ),
          step(
            'Delete it',
            'ProductsService.delete() loads the product once more, then removes it from the products collection.',
            [
              ...dbTrip('products', 'findById(id)', 'product'),
              ...dbTrip('products', 'findByIdAndDelete(id)', 'ok'),
            ],
          ),
          reply(
            sc,
            200,
            'An empty 200 goes back',
            'The service returns nothing, so the response has no body.',
          ),
        ],
      },
      {
        id: 'not-admin',
        label: 'Logged in, not admin',
        status: 401,
        steps: [
          ...inbound(sc),
          firstRead('product'),
          step(
            'Admins only',
            'request.user.role is "user", so the controller throws UnauthorizedException. The product was read, but nothing is deleted.',
            [],
            { focus: 'products' },
          ),
          reply(
            sc,
            401,
            'Not authorized',
            'Because the existence check runs first, a non-admin gets 401 for a real product and 404 for a missing one.',
          ),
        ],
      },
      {
        id: 'not-found',
        label: 'No such product',
        status: 404,
        steps: [
          ...inbound(sc),
          firstRead('null'),
          reply(
            sc,
            404,
            'Product not found',
            'ProductsService.findById() throws NotFoundException, before the role is ever checked.',
          ),
        ],
      },
      noTokenVariant(sc),
    ];
  },
);

/* ---- Cart --------------------------------------------------------- */

define(
  {
    id: 'add-to-cart',
    group: 'Cart',
    name: 'Add to cart',
    method: 'POST',
    path: '/cart/items',
    module: 'carts',
    guarded: true,
    summary:
      'Carts owns neither products nor users, so it asks both modules over the event bus before it touches the cart.',
    pipeText:
      'AddToCartDto is checked: productId is a non-empty string, quantity is a positive number.',
    handler: [
      'CartsController.addItem()',
      'The controller checks that productId is a valid ObjectId, takes the email from request.user.sub and calls CartsService.addItem().',
    ],
  },
  (sc) => {
    const askProducts = step(
      'Carts asks Products over the event bus',
      'CartsService does not import ProductsService. It emits product.lookup.request with a fresh requestId; RequestResponseService then waits (up to 10 s) for the product.lookup.response carrying the same id.',
      [[bus('carts', 'products', 'product.lookup.request')]],
    );
    const productsReply = (result) =>
      step(
        'Products looks it up and replies',
        'ProductsService listens with @OnEvent("product.lookup.request"), reads the product, and emits product.lookup.response with the same requestId.',
        [
          ...dbTrip('products', 'findById(productId)', result),
          [bus('products', 'carts', 'product.lookup.response')],
        ],
      );
    return [
      {
        id: 'ok',
        label: 'Success',
        status: 201,
        steps: [
          ...inbound(sc),
          askProducts,
          productsReply('product'),
          step(
            'Enough stock?',
            'Carts compares product.stock with the requested quantity before it touches the cart. Here 25 ≥ 2, so it continues.',
            [],
            { focus: 'carts' },
          ),
          step(
            'Who is this user?',
            'The token only carries the email, but carts are keyed by the user _id — so Carts asks Users over the bus as well.',
            [
              [bus('carts', 'users', 'user.lookup.request')],
              ...dbTrip('users', 'findOne({ email })', 'user'),
              [bus('users', 'carts', 'user.lookup.response')],
            ],
          ),
          step(
            'Load the cart',
            'Carts finds the cart for that userId — or creates an empty one the first time this user shops.',
            dbTrip('carts', 'findOne({ userId })', 'cart'),
          ),
          step(
            'Add the item and save',
            'The line is pushed (or its quantity raised if the product is already there), totalAmount is recalculated, and the cart is saved.',
            dbTrip('carts', 'save cart', 'saved cart'),
          ),
          reply(
            sc,
            201,
            'The updated cart goes back',
            'Each line keeps a snapshot of the product name and unit price at the moment it was added.',
          ),
        ],
      },
      {
        id: 'no-stock',
        label: 'Not enough stock',
        status: 400,
        steps: [
          ...inbound(sc),
          askProducts,
          productsReply('product'),
          step(
            'Enough stock?',
            'product.stock is 1 but the request asks for 2. Carts throws BadRequestException.',
            [],
            { focus: 'carts' },
          ),
          reply(
            sc,
            400,
            'Insufficient stock',
            'The cart is never loaded or changed — the check happens before any write.',
          ),
        ],
      },
      {
        id: 'no-product',
        label: 'Product not found',
        status: 404,
        steps: [
          ...inbound(sc),
          askProducts,
          productsReply('null'),
          reply(
            sc,
            404,
            'Product not found',
            'The response event came back with product: null, so Carts throws NotFoundException.',
          ),
        ],
      },
      noTokenVariant(sc),
    ];
  },
);

/**
 * CartsService.getUserCart(), which every other cart route starts with:
 * resolve the user over the bus, then read that user's cart.
 */
const loadCart = (found = 'cart') => [
  step(
    'Who is this user?',
    'The token only carries the email, but carts are keyed by the user _id — so Carts asks Users over the event bus and waits for the reply.',
    [
      [bus('carts', 'users', 'user.lookup.request')],
      ...dbTrip('users', 'findOne({ email })', 'user'),
      [bus('users', 'carts', 'user.lookup.response')],
    ],
  ),
  step(
    'Load the cart',
    'With the user _id in hand, Carts reads that user’s cart.',
    dbTrip('carts', 'findOne({ userId })', found),
  ),
];

define(
  {
    id: 'view-cart',
    group: 'Cart',
    name: 'View my cart',
    method: 'GET',
    path: '/cart',
    module: 'carts',
    guarded: true,
    summary:
      'Reads the current user’s cart — and quietly creates one the first time it is asked for.',
    handler: [
      'CartsController.getUserCart()',
      'The controller takes the email from request.user.sub and calls CartsService.getUserCart().',
    ],
  },
  (sc) => [
    {
      id: 'ok',
      label: 'Success',
      status: 200,
      steps: [
        ...inbound(sc),
        ...loadCart(),
        reply(
          sc,
          200,
          'The cart goes back',
          'Each line carries the product name and unit price as they were when the item was added.',
        ),
      ],
    },
    {
      id: 'first-visit',
      label: 'First visit',
      status: 200,
      steps: [
        ...inbound(sc),
        ...loadCart('null'),
        step(
          'Create an empty cart',
          'This user has no cart yet, so Carts creates one on the spot: no items, a total of 0.',
          dbTrip('carts', 'insert empty cart', 'new cart'),
        ),
        reply(
          sc,
          200,
          'The new, empty cart goes back',
          'Reading the cart never answers 404 — a missing cart is simply created.',
        ),
      ],
    },
    noTokenVariant(sc),
  ],
);

define(
  {
    id: 'update-cart-item',
    group: 'Cart',
    name: 'Change a quantity',
    method: 'PATCH',
    path: '/cart/items/{productId}',
    module: 'carts',
    guarded: true,
    summary:
      'Sets a new quantity for a product already in the cart, after asking Products whether there is enough stock.',
    pipeText:
      'UpdateCartItemDto is checked: quantity must be a positive number, at least 1.',
    handler: [
      'CartsController.updateItemQuantity()',
      'The controller checks that productId is a valid ObjectId and calls CartsService.updateItemQuantity().',
    ],
  },
  (sc) => {
    const inCart = step(
      'Is the product in the cart?',
      'Carts looks for the line with this productId. It is there, so the service carries on.',
      [],
      { focus: 'carts' },
    );
    const stockCheck = step(
      'Check the stock with Products',
      'Before it changes anything, Carts asks Products for the current stock over the event bus.',
      [
        [bus('carts', 'products', 'product.lookup.request')],
        ...dbTrip('products', 'findById(productId)', 'product'),
        [bus('products', 'carts', 'product.lookup.response')],
      ],
    );
    return [
      {
        id: 'ok',
        label: 'Success',
        status: 200,
        steps: [
          ...inbound(sc),
          ...loadCart(),
          inCart,
          stockCheck,
          step(
            'Set the quantity and save',
            'Stock is sufficient. The line gets its new quantity and total, totalAmount is recalculated, and the cart is saved.',
            dbTrip('carts', 'save cart', 'saved cart'),
          ),
          reply(
            sc,
            200,
            'The updated cart goes back',
            'The unit price stays the one copied when the item was first added.',
          ),
        ],
      },
      {
        id: 'not-in-cart',
        label: 'Not in the cart',
        status: 404,
        steps: [
          ...inbound(sc),
          ...loadCart(),
          step(
            'Is the product in the cart?',
            'No line has this productId, so Carts throws NotFoundException. Products is never asked.',
            [],
            { focus: 'carts' },
          ),
          reply(
            sc,
            404,
            'Not found in cart',
            'This route only changes an existing line — adding a product is POST /cart/items.',
          ),
        ],
      },
      {
        id: 'no-stock',
        label: 'Not enough stock',
        status: 400,
        steps: [
          ...inbound(sc),
          ...loadCart(),
          inCart,
          stockCheck,
          reply(
            sc,
            400,
            'Insufficient stock',
            'product.stock is lower than the requested quantity, so Carts throws BadRequestException. The cart keeps its old quantity.',
          ),
        ],
      },
      noTokenVariant(sc),
    ];
  },
);

define(
  {
    id: 'remove-cart-item',
    group: 'Cart',
    name: 'Remove an item',
    method: 'DELETE',
    path: '/cart/items/{productId}',
    module: 'carts',
    guarded: true,
    summary:
      'Takes one product out of the cart. Nothing needs a stock check, so Products is not involved.',
    handler: [
      'CartsController.removeItem()',
      'The controller checks that productId is a valid ObjectId and calls CartsService.removeItem().',
    ],
  },
  (sc) => [
    {
      id: 'ok',
      label: 'Success',
      status: 200,
      steps: [
        ...inbound(sc),
        ...loadCart(),
        step(
          'Remove the line and save',
          'Carts finds the line with this productId, removes it, recalculates totalAmount and saves the cart.',
          dbTrip('carts', 'save cart', 'saved cart'),
        ),
        reply(
          sc,
          200,
          'The updated cart goes back',
          'The cart document itself stays, even when its last item is gone.',
        ),
      ],
    },
    {
      id: 'not-in-cart',
      label: 'Not in the cart',
      status: 404,
      steps: [
        ...inbound(sc),
        ...loadCart(),
        reply(
          sc,
          404,
          'Not found in cart',
          'No line has this productId, so Carts throws NotFoundException and nothing is saved.',
        ),
      ],
    },
    noTokenVariant(sc),
  ],
);

define(
  {
    id: 'clear-cart',
    group: 'Cart',
    name: 'Clear my cart',
    method: 'DELETE',
    path: '/cart',
    module: 'carts',
    guarded: true,
    summary:
      'Empties the cart in one go. Placing an order triggers this same code through a cart.clear.request event.',
    handler: [
      'CartsController.clearCart()',
      'The controller takes the email from request.user.sub and calls CartsService.clearCart().',
    ],
  },
  (sc) => [
    {
      id: 'ok',
      label: 'Success',
      status: 200,
      steps: [
        ...inbound(sc),
        ...loadCart(),
        step(
          'Empty it and save',
          'items becomes an empty array, totalAmount becomes 0, and the cart is saved.',
          dbTrip('carts', 'save({ items: [] })', 'empty cart'),
        ),
        reply(
          sc,
          200,
          'The empty cart goes back',
          'The cart is emptied, not deleted — the same document is reused for the next shop.',
        ),
      ],
    },
    noTokenVariant(sc),
  ],
);

/* ---- Orders ------------------------------------------------------- */

define(
  {
    id: 'place-order',
    group: 'Orders',
    name: 'Place an order',
    method: 'POST',
    path: '/orders',
    module: 'orders',
    guarded: true,
    summary:
      'The busiest flow in the system: Orders coordinates Carts, Users and Products entirely through events, then announces the new order.',
    pipeText:
      'CreateOrderDto is checked, including the nested ShippingAddressDto: street, city, state, postalCode and country must be non-empty strings.',
    handler: [
      'OrdersController.createOrder()',
      'The controller takes the email from request.user.sub and calls OrdersService.createOrder(). The service first asks Mongo whether transactions are available (replica sets only) — on the standalone Docker Mongo they are not, so it runs without one.',
    ],
  },
  (sc) => {
    const upToCart = [
      ...inbound(sc),
      step(
        'Fetch the cart and the user — in parallel',
        'Orders needs both and owns neither. Promise.all sends two request events at once; each gets its own requestId, so the replies cannot be mixed up.',
        [
          [
            bus('orders', 'carts', 'cart.lookup.request'),
            bus('orders', 'users', 'user.lookup.request'),
          ],
        ],
      ),
      step(
        'Users answers Orders',
        'UsersService handles user.lookup.request, finds the user by email and replies with { _id, email, name }.',
        [
          ...dbTrip('users', 'findOne({ email })', 'user'),
          [bus('users', 'orders', 'user.lookup.response')],
        ],
      ),
      step(
        'Carts has to resolve the user too',
        'CartsService.getUserCart() also only has the email, so before it can read the cart it does its own user lookup over the bus.',
        [
          [bus('carts', 'users', 'user.lookup.request')],
          ...dbTrip('users', 'findOne({ email })', 'user'),
          [bus('users', 'carts', 'user.lookup.response')],
        ],
      ),
    ];
    const cartReply = (text, result) =>
      step('Carts answers Orders', text, [
        ...dbTrip('carts', 'findOne({ userId })', result),
        [bus('carts', 'orders', 'cart.lookup.response')],
      ]);
    const filledCart = cartReply(
      'With the user _id in hand, Carts reads the cart and replies with its items and total. Orders checks that the cart is not empty.',
      'cart',
    );
    return [
      {
        id: 'ok',
        label: 'Success',
        status: 201,
        steps: [
          ...upToCart,
          filledCart,
          step(
            'Validate stock for every line',
            'Orders sends all cart lines to Products in a single stock.validation.request. Products checks each one and answers { allValid, validationResults }.',
            [
              [bus('orders', 'products', 'stock.validation.request')],
              ...dbTrip('products', 'findById() × lines', 'stock levels'),
              [bus('products', 'orders', 'stock.validation.response')],
            ],
          ),
          step(
            'Save the order',
            'Orders copies the cart lines (name, quantity, prices) into a new order, gives it an ORD-YYYYMMDD-###### number and the status "pending".',
            dbTrip('orders', 'insert order', 'saved order'),
          ),
          step(
            'Empty the cart',
            'Orders asks Carts to clear the cart and waits for the confirmation. (Carts repeats its user lookup first — the same hop as step 6.)',
            [
              [bus('orders', 'carts', 'cart.clear.request')],
              ...dbTrip('carts', 'save({ items: [] })', 'ok'),
              [bus('carts', 'orders', 'cart.clear.response')],
            ],
          ),
          step(
            'Announce it, and answer',
            'Orders emits order.created — a fire-and-forget event that nobody awaits — and returns the saved order to the client straight away.',
            [
              [
                pkt(wayBack('orders', true), statusText(201), 'res'),
                bus('orders', 'products', 'order.created'),
              ],
            ],
            { respond: true },
          ),
          step(
            'Stock is reduced afterwards',
            'ProductsService handles order.created on its own time: for each line it reloads the product and lowers its stock. The client already has its answer — a failure here is only logged.',
            [
              [pkt('db:products', 'findById()', 'db')],
              [pkt('~db:products', 'product', 'db')],
              [pkt('db:products', 'save(stock − qty)', 'db')],
            ],
          ),
        ],
      },
      {
        id: 'empty-cart',
        label: 'Cart is empty',
        status: 400,
        steps: [
          ...upToCart,
          cartReply(
            'Carts reads the cart and replies — but items is an empty array.',
            'empty cart',
          ),
          reply(
            sc,
            400,
            'Cart is empty',
            'Orders throws BadRequestException. Stock is never checked and no order is written.',
          ),
        ],
      },
      {
        id: 'no-stock',
        label: 'Out of stock',
        status: 400,
        steps: [
          ...upToCart,
          filledCart,
          step(
            'Validate stock for every line',
            'Products finds a line asking for more than is in stock and answers allValid: false, with the reason for each failing line.',
            [
              [bus('orders', 'products', 'stock.validation.request')],
              ...dbTrip('products', 'findById() × lines', 'stock levels'),
              [bus('products', 'orders', 'stock.validation.response')],
            ],
          ),
          reply(
            sc,
            400,
            'Stock validation failed',
            'Orders throws BadRequestException with the reasons joined together. No order is saved and the cart stays as it was.',
          ),
        ],
      },
      noTokenVariant(sc),
    ];
  },
);

define(
  {
    id: 'my-orders',
    group: 'Orders',
    name: 'List my orders',
    method: 'GET',
    path: '/orders',
    module: 'orders',
    guarded: true,
    summary:
      'A protected, paginated read. Orders still needs the bus once, to turn the email in the token into a user _id.',
    handler: [
      'OrdersController.getUserOrders()',
      'The controller clamps page to ≥ 1 and limit to 1–50, then calls OrdersService.getUserOrders().',
    ],
  },
  (sc) => [
    {
      id: 'ok',
      label: 'Success',
      status: 200,
      steps: [
        ...inbound(sc),
        step(
          'Resolve the user',
          'Orders are stored by userId, and the token only has the email. Orders sends user.lookup.request over the bus and waits for the reply.',
          [
            [bus('orders', 'users', 'user.lookup.request')],
            ...dbTrip('users', 'findOne({ email })', 'user'),
            [bus('users', 'orders', 'user.lookup.response')],
          ],
        ),
        step(
          'A page of orders, plus the total',
          'Newest first: find({ userId }).sort({ createdAt: -1 }) and countDocuments({ userId }) run in parallel.',
          [
            [
              pkt('db:orders', 'find({ userId })', 'db'),
              pkt('db:orders', 'countDocuments()', 'db'),
            ],
            [
              pkt('~db:orders', 'orders[]', 'db'),
              pkt('~db:orders', 'total', 'db'),
            ],
          ],
        ),
        reply(
          sc,
          200,
          'Orders and pagination go back',
          'Only this user’s orders are ever queried — the userId filter comes from the token, not from the request.',
        ),
      ],
    },
    noTokenVariant(sc),
  ],
);

define(
  {
    id: 'get-order',
    group: 'Orders',
    name: 'Get one order',
    method: 'GET',
    path: '/orders/{id}',
    module: 'orders',
    guarded: true,
    summary:
      'Returns one order — but only to the user who placed it. Anyone else is told it does not exist.',
    handler: [
      'OrdersController.getOrderById()',
      'The controller checks that the id is a valid ObjectId and calls OrdersService.getOrderById() with the email from the token.',
    ],
  },
  (sc) => {
    const load = (result) =>
      step(
        'Load the order',
        'OrdersService reads the order by _id before it knows whose it is.',
        dbTrip('orders', 'findById(id)', result),
      );
    const whoIsAsking = step(
      'Who is asking?',
      'The order stores a userId; the token carries an email. Orders asks Users over the event bus for this user’s _id.',
      [
        [bus('orders', 'users', 'user.lookup.request')],
        ...dbTrip('users', 'findOne({ email })', 'user'),
        [bus('users', 'orders', 'user.lookup.response')],
      ],
    );
    return [
      {
        id: 'ok',
        label: 'Success',
        status: 200,
        steps: [
          ...inbound(sc),
          load('order'),
          whoIsAsking,
          step(
            'Is it their order?',
            'order.userId is compared with the user’s _id. They match.',
            [],
            { focus: 'orders' },
          ),
          reply(
            sc,
            200,
            'The order goes back',
            'With the lines and prices exactly as they were when the order was placed.',
          ),
        ],
      },
      {
        id: 'not-yours',
        label: 'Someone else’s order',
        status: 404,
        steps: [
          ...inbound(sc),
          load('order'),
          whoIsAsking,
          step(
            'Is it their order?',
            'order.userId belongs to a different user. The service throws NotFoundException — the same error as for an id that does not exist.',
            [],
            { focus: 'orders' },
          ),
          reply(
            sc,
            404,
            'Order not found',
            'Answering 404 rather than 403 means the response does not reveal that the order exists.',
          ),
        ],
      },
      {
        id: 'not-found',
        label: 'No such order',
        status: 404,
        steps: [
          ...inbound(sc),
          load('null'),
          reply(
            sc,
            404,
            'Order not found',
            'Nothing has that id, so OrdersService throws NotFoundException without ever asking Users.',
          ),
        ],
      },
      noTokenVariant(sc),
    ];
  },
);

/* ---- App ---------------------------------------------------------- */

define(
  {
    id: 'hello',
    group: 'App',
    name: 'Say hello',
    method: 'GET',
    path: '/',
    module: 'app',
    guarded: false,
    summary:
      'The shortest possible trip through the app — useful as a "is it up?" check.',
    handler: [
      'AppController.getHello()',
      'The router calls AppController.getHello(), which returns the greeting from AppService.',
    ],
  },
  (sc) => [
    {
      id: 'ok',
      label: 'Success',
      status: 200,
      steps: [
        ...inbound(sc),
        reply(
          sc,
          200,
          'A plain-text greeting goes back',
          'No guard, no validation, no event, no database — the request only touches the root module.',
        ),
      ],
    },
  ],
);

/** Id of an endpoint's entry on the API reference page. */
const anchorFor = (method, path) =>
  `${method}-${path}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

export { scenarios, statusText, anchorFor };
