<?php
declare(strict_types=1);

namespace DnaSite;

/** Private runtime files. All read/modify/write operations hold an exclusive lock. */
final class Storage
{
    public function __construct(private string $directory)
    {
    }

    public function path(string $relative): string
    {
        return $this->directory . '/' . $relative;
    }

    public function locked(string $relative, callable $operation): mixed
    {
        $path = $this->path($relative);
        $mask = umask(0077);
        try {
            $this->ensureDirectory($this->directory);
            $this->ensureDirectory(dirname($path));
            $file = fopen($path, 'c+b');
        } finally {
            umask($mask);
        }
        if ($file === false) {
            throw new \RuntimeException('Cannot open runtime file');
        }
        try {
            if (!chmod($path, 0600) || !flock($file, LOCK_EX)) {
                throw new \RuntimeException('Cannot secure runtime file');
            }
            return $operation($file);
        } finally {
            flock($file, LOCK_UN);
            fclose($file);
        }
    }

    private function ensureDirectory(string $path): void
    {
        // Another worker may create the directory between the check and mkdir.
        if (!is_dir($path) && !@mkdir($path, 0700, true) && !is_dir($path)) {
            throw new \RuntimeException('Cannot create runtime directory');
        }
        if (!chmod($path, 0700)) {
            throw new \RuntimeException('Cannot secure runtime directory');
        }
    }

    public static function readJson($file): array
    {
        rewind($file);
        $text = stream_get_contents($file);
        if ($text === false) {
            throw new \RuntimeException('Cannot read runtime file');
        }
        if ($text === '') {
            return [];
        }
        $value = json_decode($text, true, 512, JSON_THROW_ON_ERROR);
        if (!is_array($value)) {
            throw new \RuntimeException('Invalid runtime file');
        }
        return $value;
    }

    public static function write($file, string $text): void
    {
        if (!rewind($file) || !ftruncate($file, 0)) {
            throw new \RuntimeException('Cannot reset runtime file');
        }
        self::append($file, $text);
    }

    public static function append($file, string $text): void
    {
        $offset = 0;
        $length = strlen($text);
        while ($offset < $length) {
            $written = fwrite($file, substr($text, $offset));
            if ($written === false || $written === 0) {
                throw new \RuntimeException('Cannot write runtime file');
            }
            $offset += $written;
        }
        if (!fflush($file)) {
            throw new \RuntimeException('Cannot flush runtime file');
        }
    }
}
