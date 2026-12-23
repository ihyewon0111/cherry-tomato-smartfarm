#!/usr/bin/env python
"""관제 웹(v2.0) 관리 명령. 예: python web/manage.py runserver"""
import os
import sys


def main():
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "farmweb.settings")
    from django.core.management import execute_from_command_line
    execute_from_command_line(sys.argv)


if __name__ == "__main__":
    main()
