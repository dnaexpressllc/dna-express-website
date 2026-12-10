<?php
declare(strict_types=1);

ini_set('display_errors', '0');
header_remove('X-Powered-By');
ini_set('log_errors', '1');

spl_autoload_register(static function (string $class): void {
    $prefix = 'DnaSite\\';
    if (!str_starts_with($class, $prefix)) {
        return;
    }
    $name = substr($class, strlen($prefix));
    if (preg_match('/\A[A-Za-z][A-Za-z0-9]*\z/', $name) === 1) {
        $path = __DIR__ . '/src/' . $name . '.php';
        if (is_file($path)) {
            require $path;
        }
    }
});

// Convert runtime warnings to the same generic failure as other exceptions.
set_error_handler(static function (int $severity): bool {
    // Deprecation notices (e.g. on a newer PHP than 8.4) are logged, never turned into failures.
    if ((error_reporting() & $severity) === 0 || ($severity & (E_DEPRECATED | E_USER_DEPRECATED)) !== 0) {
        return false;
    }
    throw new ErrorException('Handler runtime failure', 0, $severity);
});
set_exception_handler(static function (Throwable $exception): void {
    error_log('DNA form handler: uncaught failure.');
    \DnaSite\Response::send(502, 'failed');
});

try {
    $configPath = getenv('DNA_SITE_CONFIG');
    \DnaSite\Config::load($configPath === false ? __DIR__ . '/config.php' : $configPath);
} catch (Throwable $exception) {
    error_log('DNA form handler: configuration failure.');
    \DnaSite\Response::send(502, 'failed');
    exit;
}
