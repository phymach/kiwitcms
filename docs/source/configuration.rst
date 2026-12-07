.. _configuration:

Kiwi TCMS configuration settings
================================

All sensible settings are defined in ``tcms/settings/common.py``. You will have
to update some of them for your particular production environment.

.. note::

    After adjusting settings for your environment you may want to
    :ref:`configure-bug-trackers`!

.. note::

    Additional information how to override Kiwi TCMS behavior can be found at
    `<http://kiwitcms.org/blog/tags/customization/>`_!

.. literalinclude:: ../../tcms/settings/common.py
   :language: python


Augmenting behavior with signal handlers
----------------------------------------

Kiwi TCMS defines signals which are triggered during specific events.
Administrators may override the default handlers and/or connect additional
ones to augment the default behavior of Kiwi TCMS. For more information
refer to :mod:`tcms.signals`.


Language and emojis
-------------------

By default our ``docker-compose.yml`` file is configured with MariaDB and
uses charset ``utf8mb4`` and collation ``utf8mb4_unicode_ci``. That should
be sufficient to support many languages plus emojis. If you are having troubles
consult `MariaDB Character Sets and Collations <https://mariadb.com/kb/en/character-sets/>`_
documentation.

If you need to change the default settings see ``docker-compose.yml`` or
``/etc/mysql/conf.d/mariadb.cnf`` if using a stand alone DB server! On the
application side see ``DATABASES['default']['OPTIONS']`` in
``tcms/settings/common.py``.


Time zone settings
------------------

By default Kiwi TCMS is configured to use the ``UTC`` time zone.
``/etc/localtime`` inside the docker image also points to
``/usr/share/zoneinfo/Etc/UTC``!

The settings which control this behavior are:

- ``USE_TZ`` - controls whether or not Django uses timezone-aware
  datetime objects internally. Can also be controlled via ``KIWI_USE_TZ``
  environment variable
- ``TIME_ZONE`` - a string representing the time zone for this application.
  This should match the actual configuration of your server/docker container!
  Can also be controlled via ``KIWI_TIME_ZONE`` environment variable.


Your server/docker container clock should also match the accurate time of day!

.. important::

    Unlike language there is no way to automatically receive time zone
    information from the browser and display different values for users.
    Instead Kiwi TCMS displays the current server time & time zone in the
    navigation bar! All other timestamps are in the same time zone!


.. _email-settings:

E-mail settings
---------------

Kiwi TCMS supports email notifications which by default are sent over SMTP and
need to be configured via the following settings:

- Common settings::

    SERVER_EMAIL = DEFAULT_FROM_EMAIL = 'kiwi@example.com'
    # additional Kiwi TCMS setting
    EMAIL_SUBJECT_PREFIX = '[Kiwi-TCMS] '

- SMTP specific settings::

    EMAIL_HOST = 'smtp.example.com'
    EMAIL_PORT = 25
    EMAIL_HOST_USER = 'smtp_username'
    EMAIL_HOST_PASSWORD = 'smtp_password'

To enable SSL or TLS support include one of the following::

    EMAIL_USE_TLS = True
    EMAIL_USE_SSL = True

For more details refer to Django documentation at https://docs.djangoproject.com/en/3.0/topics/email/


Testing and debugging e-mail configuration
------------------------------------------
Sending test e-mail to one or more addresses::

    docker exec -it kiwi_web /Kiwi/manage.py sendtestemail user1@example1.tld user2@example2.tld ...

More details at: https://docs.djangoproject.com/en/3.0/ref/django-admin/#sendtestemail


Using Amazon SES instead of SMTP email
--------------------------------------

If you'd like to use an external email service, like Amazon SES you need
to configure the following settings too::

    EMAIL_BACKEND = 'django_ses.SESBackend'
    AWS_SES_ACCESS_KEY_ID = 'xxxxxxxxxxxxxxxxxxxx'
    AWS_SES_SECRET_ACCESS_KEY = 'YYYYYYYYYYYYYYYYYYYYYYYYYYYYYYYYYYYYYYYY'

Also modify ``Dockerfile`` to include the following lines::

    RUN pip install django_ses

.. warning::

    The django-ses add-on is available as part of Kiwi TCMS Enterprise!


Kerberos authentication
-----------------------

See
`kiwitcms-auth-kerberos <https://github.com/kiwitcms/kiwitcms-auth-kerberos>`_.


Keycloak / OpenID Connect single sign-on
----------------------------------------

Kiwi TCMS can authenticate users against a Keycloak realm, or any other
OpenID Connect provider which supports discovery, via the
Authorization Code flow with a confidential client. When single sign-on
is enabled user accounts come from the identity provider: self-registration
via ``/accounts/register/`` is disabled regardless of
``KIWI_REGISTRATION_ENABLED`` and the *Register* links are hidden.

All settings can be configured via environment variables
(or overridden in ``local_settings.py`` using the Django setting name):

=================================  ==================================  =============  ===========
Environment variable               Django setting                      Default        Description
=================================  ==================================  =============  ===========
``KIWI_SSO_ENABLED``               ``SSO_ENABLED``                     ``False``      Enable single sign-on
``KIWI_SSO_OIDC_ENDPOINT``         ``SOCIAL_AUTH_OIDC_OIDC_ENDPOINT``  (empty)        Realm issuer URL, e.g. ``https://kc.example.com/realms/kiwitcms``, without a trailing slash
``KIWI_SSO_CLIENT_ID``             ``SOCIAL_AUTH_OIDC_KEY``            (empty)        Client ID
``KIWI_SSO_CLIENT_SECRET``         ``SOCIAL_AUTH_OIDC_SECRET``         (empty)        Client secret. May also be a path to a file, e.g. a Docker secret under ``/run/secrets/``
``KIWI_SSO_VERIFY_SSL``            ``SOCIAL_AUTH_VERIFY_SSL``          ``True``       Verify the TLS certificate of the identity provider
``KIWI_SSO_LOCAL_LOGIN_ENABLED``   ``SSO_LOCAL_LOGIN_ENABLED``         ``True``       Keep the username/password login form and password reset pages
``KIWI_SSO_AUTO_CREATE_USERS``     ``SSO_AUTO_CREATE_USERS``           ``True``       Create an account on first login. New accounts are approved according to ``AUTO_APPROVE_NEW_USERS``
``KIWI_SSO_ASSOCIATE_BY_EMAIL``    ``SSO_ASSOCIATE_BY_EMAIL``          ``True``       Link an existing account with the same, verified email address on first login
``KIWI_SSO_GROUPS_CLAIM``          ``SSO_GROUPS_CLAIM``                ``groups``     Claim which contains the user's groups
``KIWI_SSO_GROUP_MAPPING``         ``SSO_GROUP_MAPPING``               ``{}``         JSON object mapping IdP groups to lists of Kiwi TCMS groups
``KIWI_SSO_SUPERUSER_GROUPS``      ``SSO_SUPERUSER_GROUPS``            (empty)        Comma separated IdP groups whose members become superusers
``KIWI_SSO_LOGOUT_FROM_IDP``       ``SSO_LOGOUT_FROM_IDP``             ``True``       Also log out of the identity provider when logging out of Kiwi TCMS
``KIWI_SSO_LOGIN_BUTTON_LABEL``    ``SSO_LOGIN_BUTTON_LABEL``          ``Keycloak``   Text of the *Log in with ...* button
=================================  ==================================  =============  ===========

Accounts are linked to the identity provider via the immutable ``sub``
claim. On every login ``first_name``, ``last_name`` and ``email`` are
updated from the ``given_name``, ``family_name`` and ``email`` claims.
Accounts created via single sign-on don't have a usable password and
can't use the ``Auth.login`` API method unless an administrator sets
a local password for them.

Group mapping example::

    KIWI_SSO_GROUP_MAPPING='{"kiwi-admins": ["Administrator"]}'
    KIWI_SSO_SUPERUSER_GROUPS=kiwi-admins

On every login users are added to, or removed from, the Kiwi TCMS groups
which appear in the mapping (*managed groups*) according to their IdP groups.
Other groups, e.g. those assigned manually, are not modified.

.. note::

    Avoid mapping any of the ``DEFAULT_GROUPS`` (``Tester`` by default).
    A mapped group becomes managed and is removed from every user who isn't
    a member of the corresponding IdP group, including newly created accounts.
Mapped groups which don't exist in Kiwi TCMS are skipped and a warning is logged.
When ``KIWI_SSO_SUPERUSER_GROUPS`` is empty the superuser flag is never changed.

.. warning::

    If you override ``AUTHENTICATION_BACKENDS`` you must keep
    ``tcms.kiwi_auth.sso.backends.KeycloakOIDC`` in the list!

Configuring the Keycloak client
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~

In your realm create an *OpenID Connect* client with:

- *Client authentication*: ON; *Standard flow*: ON; other flows OFF
- *Valid redirect URIs*: ``https://<kiwi-host>/complete/oidc/``
- *Valid post logout redirect URIs*: ``https://<kiwi-host>/accounts/login/``
- Under *Client scopes -> <client>-dedicated* add a *Group Membership* mapper
  with *Token Claim Name* ``groups``, *Full group path* OFF and
  *Add to ID token* / *Add to userinfo* ON
- Copy the client secret from the *Credentials* tab into ``KIWI_SSO_CLIENT_SECRET``

``<kiwi-host>`` is the public host name (and port, if not 443) under which
users access Kiwi TCMS. If Kiwi TCMS runs behind a reverse proxy make sure
the proxy passes the original ``Host`` header.

Locked out (break-glass)
~~~~~~~~~~~~~~~~~~~~~~~~

If the identity provider is unavailable and ``KIWI_SSO_LOCAL_LOGIN_ENABLED``
is ``False`` set ``KIWI_SSO_LOCAL_LOGIN_ENABLED=True`` (or ``KIWI_SSO_ENABLED=False``),
restart the container and log in with a local superuser. Such an account
can be created or given a password via ``manage.py createsuperuser``
or ``manage.py changepassword``.

Local development environment
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~

``docker-compose.local.yml`` starts a development Keycloak on
``http://localhost:8180`` which imports ``tests/keycloak/kiwitcms-realm.json``
with the users ``alice`` (group ``kiwi-testers``), ``bob`` (``kiwi-admins``,
mapped to *Administrator* and superuser) and ``carol`` (no groups); every
user also gets the default *Tester* group; passwords are ``<username>-dev-pass``::

    docker build -t kiwitcms:local .
    docker compose -f docker-compose.yml -f docker-compose.local.yml up -d
    docker exec -it kiwi_web /Kiwi/manage.py initial_setup   # first time only

Then open ``https://localhost/accounts/login/`` and click *Log in with Keycloak*.
The Keycloak admin console is at ``http://localhost:8180/admin/`` (``admin`` / ``admin``).
These credentials are for local development only!


Anonymous read-only access
--------------------------

.. versionchanged:: 8.7

By default Kiwi TCMS requires :ref:`permissions<managing-permissions>`,
including view permissions which means users must be logged in!
If you wish to allow anonymous read-only access then define the following setting::

    AUTHENTICATION_BACKENDS = [
        'django.contrib.auth.backends.ModelBackend',
        'guardian.backends.ObjectPermissionBackend',
        'tcms.kiwi_auth.backends.AnonymousViewBackend',
    ]

.. versionadded:: 8.7

    ``tcms.kiwi_auth.backends.AnonymousViewBackend`` was added instead of the
    previous ``PUBLIC_VIEWS`` setting.

.. versionchanged:: 8.8

    ``guardian.backends.ObjectPermissionBackend`` was added and the
    ``AUTHENTICATION_BACKENDS`` setting is now explicitly specified!
