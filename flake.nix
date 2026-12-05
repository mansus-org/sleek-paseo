{
  description = "Paseo - self-hosted daemon for AI coding agents";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
  };

  outputs =
    {
      self,
      nixpkgs,
    }:
    let
      supportedSystems = [
        "x86_64-linux"
        "aarch64-linux"
        "x86_64-darwin"
        "aarch64-darwin"
      ];
      forAllSystems = nixpkgs.lib.genAttrs supportedSystems;
      pkgsFor = system: import nixpkgs { inherit system; };
    in
    {
      packages = forAllSystems (
        system:
        let
          pkgs = pkgsFor system;
          paseo = pkgs.callPackage ./nix/package.nix { };
          versionParts = pkgs.lib.splitString "." paseo.version;
          sourceRevision = if self ? revCount && self.revCount != null then self.revCount else 0;
          buildRevision = sourceRevision - (sourceRevision / 10000) * 10000;
          desktopBuildVersion = pkgs.lib.concatStringsSep "." [
            (builtins.elemAt versionParts 0)
            (builtins.elemAt versionParts 1)
            (toString buildRevision)
          ];
        in
        {
          default = paseo;
          paseo = paseo;
          desktop = pkgs.callPackage ./nix/desktop-package.nix {
            inherit paseo;
            buildVersion = desktopBuildVersion;
          };
        }
      );

      checks = forAllSystems (
        system:
        let
          pkgs = pkgsFor system;
          packages = self.packages.${system};
          license = (builtins.fromJSON (builtins.readFile ./package.json)).license;
        in
        {
          license-metadata =
            assert packages.paseo.meta.license.spdxId == license;
            assert packages.desktop.meta.license.spdxId == license;
            pkgs.runCommand "paseo-license-metadata" { } "touch $out";
        }
      );

      nixosModules.default = self.nixosModules.paseo;
      nixosModules.paseo =
        { pkgs, lib, ... }:
        {
          imports = [ ./nix/module.nix ];
          services.paseo.package = lib.mkDefault self.packages.${pkgs.stdenv.hostPlatform.system}.default;
        };

      devShells = forAllSystems (
        system:
        let
          pkgs = pkgsFor system;
        in
        {
          default = pkgs.mkShell {
            # Mirror nix/package.nix so local dev matches the packaged build:
            # node 22 (the project pins it; node:sqlite needs >=22.16), python3 +
            # a C toolchain (from mkShell's stdenv) for node-pty's node-gyp build,
            # libuv headers for node-pty, and libstdc++ at runtime for the
            # sherpa-onnx prebuilt speech binaries.
            packages = [
              pkgs.nodejs_22
              pkgs.python3
              pkgs.git
              pkgs.pkg-config
            ];
            buildInputs = [
              pkgs.libuv
              pkgs.stdenv.cc.cc.lib
            ];
            shellHook = ''
              export npm_config_nodedir=${pkgs.nodejs_22}
              export LD_LIBRARY_PATH=${pkgs.stdenv.cc.cc.lib}/lib:${pkgs.libuv}/lib''${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}
              echo "Paseo dev shell — node $(node --version), npm $(npm --version)"
              echo
              echo "First-time setup (onnxruntime's networked install is skipped on purpose):"
              echo "  npm install --ignore-scripts"
              echo "  node scripts/postinstall-patches.mjs"
              echo "  npm rebuild node-pty"
              echo "Then: npm run build:server && npm run typecheck"
              echo "Dev daemon on the repo version: npm run dev   (do NOT touch the 6767 daemon)"
            '';
          };
        }
      );
    };
}
