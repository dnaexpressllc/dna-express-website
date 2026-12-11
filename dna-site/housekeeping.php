<?php
/*
 * Hourly cron job (cPanel → Cron Jobs), so deletion never depends on site traffic:
 *   0 * * * *  php ~/dna-site/housekeeping.php
 * Deletes per-IP rate files idle for over an hour and abuse logs older than 30 days (privacy page promise).
 * This file lives outside the web root and refuses to run from a web request.
 */
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
require __DIR__ . '/bootstrap.php';

$config = \DnaSite\Config::get();
\DnaSite\Housekeeping::run($config, new \DnaSite\Storage($config->string('data_dir')), true);
