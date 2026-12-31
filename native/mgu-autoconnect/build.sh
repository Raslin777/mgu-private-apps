#!/bin/sh
set -eu
mkdir -p build
${CXX:-g++} -std=c++17 -O2 -Wall -Wextra -Werror -static -pthread -s main.cpp -o build/mgu-autoconnect
