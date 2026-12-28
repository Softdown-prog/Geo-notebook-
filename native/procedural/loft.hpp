#ifndef GEO_NOTEBOOK_PROCEDURAL_LOFT_HPP
#define GEO_NOTEBOOK_PROCEDURAL_LOFT_HPP
#include <array>
#include <cstdint>
#include <string>
#include <vector>

namespace geo_notebook {
using Int = std::int64_t;
using Point2 = std::array<Int,2>;
using Point3 = std::array<Int,3>;
using Face = std::array<std::size_t,3>;
struct Layer { Int z,scale,x,y; };
struct LoftRecipe { Int units_per_world; std::vector<Point2> profile; std::vector<Layer> layers; };
struct GridMesh { Int grid; std::vector<Point3> vertices; std::vector<Face> faces; };

LoftRecipe parse_loft(const std::string& text);
std::string encode_loft(const LoftRecipe& recipe);
GridMesh generate_loft(const LoftRecipe& recipe);
std::vector<Point2> radial_profile(Int radius,Int quarter_segments);
std::string mesh_json(const GridMesh& mesh);
std::string mesh_obj(const GridMesh& mesh);
std::string profile_json(const std::vector<Point2>& profile);
}
#endif
